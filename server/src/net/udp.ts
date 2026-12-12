/**
 * MTUDPBase framing, Login UDP Probe Server (port + 1), and 8-byte Header UDP P2P Relay Server.
 *
 * Verified directly against CA.exe TW v34 (see docs/packets/08_UDP_P2P_AND_SYNC.md):
 *   Frame layout:      [u8 frameLen (= N + 1)][payload (N bytes)][u8 CRC8(0, frame[0..N])]
 *   Login probe:       C->S  03 00 05 a6   ->   S->C  03 00 02 b3
 *                      (a well-formed probe is exactly u16_BE(5) = 2 payload bytes; the client
 *                      sends exactly that — sub_5CADEE via sub_6F2620 — so longer op=5 prefixes
 *                      are ignored, not answered)
 *   Relay C->Relay:    MTUDPBase frame wrapping [u32_be srcAuthKey][u32_be dstAuthKey][innerPayload]
 *                      (CUDPPeer::sub_675A06 via sub_6F2630 big-endian + sub_71E510 outer MTUDPBase)
 *   Relay Relay->C:    MTUDPBase frame wrapping [innerPayload] (8-byte routing header stripped,
 *                      matching CUDPPeerManBase::sub_675FE5 -> sub_71E440)
 */

import { crc8 } from "../crypto/crc.ts";
import { DEFAULT_RATE_LIMIT_CONFIG } from "../config.ts";
import type { WorldState } from "../state/world.ts";
import { createLogger } from "../util/logger.ts";
import { normIp } from "../util/net.ts";

/**
 * Fallback for the standalone (world-less) path, used when the UDP helpers are exercised without a
 * WorldState (e.g. unit tests). Honors the *current* BNB_LOG_FORMAT on every call (matches the
 * config-time warning path) so output stays machine-parseable when json is configured.
 * World-bound callers always go through `world.logger` instead.
 */
function logStandaloneWarn(event: string, fields: Record<string, unknown>): void {
  const format = (process.env.BNB_LOG_FORMAT ?? "").trim().toLowerCase() === "json" ? "json" : "text";
  createLogger({ format, verbose: false }).warn(event, fields);
}

export const LOGIN_PROBE_REQUEST = new Uint8Array([0x03, 0x00, 0x05, 0xa6]);
export const LOGIN_PROBE_RESPONSE = new Uint8Array([0x03, 0x00, 0x02, 0xb3]);

export function encodeMtUdpFrame(payload: Uint8Array): Uint8Array {
  if (payload.length > 254) {
    throw new RangeError(`MTUDPBase payload exceeds 254 bytes: ${payload.length}`);
  }
  const frameLen = payload.length + 1;
  const out = new Uint8Array(frameLen + 1);
  out[0] = frameLen;
  out.set(payload, 1);
  out[frameLen] = crc8(0, out, 0, frameLen);
  return out;
}

export function decodeMtUdpFrame(frame: Uint8Array): Uint8Array | null {
  if (frame.length < 2) return null;
  const frameLen = frame[0]!;
  if (frameLen < 1 || frame.length < frameLen + 1) return null;
  // CA.exe verifies CRC8(0, buf[0..frameLen]) === 0
  if (crc8(0, frame, 0, frameLen + 1) !== 0) return null;
  return frame.slice(1, frameLen);
}

export interface DecodedMtUdpFrames {
  /** Payloads of every valid leading MTUDPBase frame, in datagram order. */
  frames: Uint8Array[];
  /** Bytes of `datagram` consumed by valid frames. `consumedBytes < datagram.length` means the tail was truncated/CRC-invalid. */
  consumedBytes: number;
}

/**
 * Decode all concatenated MTUDPBase frames inside a single UDP datagram (matching the `sub_71E440`
 * drain loop, which carries no count limit). Work is linear in `datagram.length`, which callers already
 * bound to `MAX_UDP_DATAGRAM_BYTES`; decoding stops at the first truncated or CRC-invalid tail.
 * Returns `null` when even the leading frame is invalid.
 */
export function decodeMtUdpFramesDetailed(datagram: Uint8Array): DecodedMtUdpFrames | null {
  const frames: Uint8Array[] = [];
  let offset = 0;
  while (offset < datagram.length) {
    const remaining = datagram.subarray(offset);
    if (remaining.length < 2) break;
    const frameLen = remaining[0]!;
    const totalLen = frameLen + 1;
    if (frameLen < 1 || remaining.length < totalLen) break;
    if (crc8(0, remaining, 0, totalLen) !== 0) break;
    frames.push(remaining.slice(1, frameLen));
    offset += totalLen;
  }
  return frames.length > 0 ? { frames, consumedBytes: offset } : null;
}

export function decodeMtUdpFrames(datagram: Uint8Array): Uint8Array[] | null {
  return decodeMtUdpFramesDetailed(datagram)?.frames ?? null;
}

export interface UdpHandle {
  port: number;
  close(): void;
}

// TW v34 clients never transmit UDP datagrams larger than 4 KiB (MTUDPBase's documented ceiling).
const MAX_UDP_DATAGRAM_BYTES = 4096;

const PROBE_MAX_PPS_PER_IP = 60;
// A single probe is exactly 4 bytes; allow coalesced datagrams (a few concatenated frames) but bound CRC work.
const MAX_PROBE_DATAGRAM_BYTES = 256;
// Fallback sweep cadence for the standalone (world-less) path. Production wires
// `rateLimits.udpProbeSweepIntervalMs` through (server.ts); 0 disables the sweeper entirely.
const PROBE_SWEEP_INTERVAL_MS = 15_000;

/**
 * Start Login UDP Probe responder on loginPort + 1 (default 3839).
 * Replies `03 00 02 b3` whenever a valid `03 00 05 a6` probe arrives. Datagrams may carry coalesced
 * MTUDPBase frames; every valid probe frame is served once, each charging the bounded per-IP PPS budget
 * (`60/s` default) to prevent UDP reflection/amplification floods. A well-formed probe is exactly
 * `u16_BE(5)`; `op === 5` frames with any other payload length are ignored (never amplified).
 * A periodic sweeper (default `rateLimits.udpProbeSweepIntervalMs` = 15 s, unref'd; `0` disables) drops
 * expired 1-second windows so the tracker table and the `bnb_udp_probe_tracked_ips` gauge reflect live source IPs.
 */
export async function startLoginUdpProbe(
  hostname: string,
  port: number,
  maxPpsPerIp = PROBE_MAX_PPS_PER_IP,
  world: WorldState | null = null,
  sweepIntervalMs = PROBE_SWEEP_INTERVAL_MS,
): Promise<UdpHandle> {
  const ipPps = new Map<string, { windowStartMs: number; count: number }>();
  // Bounded per-IP tracker table; capacity is externalized (`rateLimits.maxUdpProbeIpTrackers`, default 16_384).
  const maxIpTrackers =
    world?.config.rateLimits.maxUdpProbeIpTrackers ?? DEFAULT_RATE_LIMIT_CONFIG.maxUdpProbeIpTrackers;
  const noteTrackedIps = (): void => {
    if (world) world.udpProbeTrackedIps = ipPps.size;
  };
  const countMalformed = (): void => {
    if (world) world.metrics.udpProbeMalformed++;
  };
  const socket = await Bun.udpSocket({
    hostname,
    port,
    binaryType: "uint8array",
    socket: {
      data(sock, buf, srcPort, srcAddr, flags) {
        // Kernel truncated the datagram (MSG_TRUNC): never attempt to parse a partial frame.
        if (flags?.truncated) {
          countMalformed();
          return;
        }
        if (buf.byteLength < 4 || buf.byteLength > MAX_PROBE_DATAGRAM_BYTES) {
          countMalformed();
          return;
        }
        const bytes = new Uint8Array(buf.buffer, buf.byteOffset, buf.byteLength);
        // Drain every valid frame in the datagram (a coalesced probe datagram must be fully served,
        // not just its leading frame). Per-frame op=5 frames each charge the per-IP PPS budget.
        const decoded = decodeMtUdpFramesDetailed(bytes);
        if (!decoded) {
          countMalformed();
          return;
        }
        if (decoded.consumedBytes < bytes.length) {
          // Trailing garbage: valid frames below are still served; count the anomaly (relay parity).
          countMalformed();
        }
        for (const payload of decoded.frames) {
          // A well-formed login probe is exactly u16_BE(5) = 2 payload bytes (sub_5CADEE sends
          // nothing else). An op=5 prefix with any other payload length is not a probe:
          // silently ignore it (never reply to unverifiable junk, never count as malformed).
          if (payload.length !== 2) continue;
          const op = (payload[0]! << 8) | payload[1]!;
          if (op !== 5) continue;
          if (maxPpsPerIp > 0) {
            const now = Date.now();
            const ipKey = normIp(srcAddr) || "unknown";
            const entry = ipPps.get(ipKey);
            if (entry && now >= entry.windowStartMs && now - entry.windowStartMs < 1_000) {
              if (entry.count >= maxPpsPerIp) {
                if (world) world.metrics.udpProbeThrottled++;
                continue;
              }
              entry.count++;
            } else {
              if (!entry && ipPps.size >= maxIpTrackers) {
                for (const [k, v] of ipPps) {
                  if (v.windowStartMs > now || now - v.windowStartMs >= 1_000) ipPps.delete(k);
                }
                if (ipPps.size >= maxIpTrackers) {
                  const firstKey = ipPps.keys().next().value;
                  if (firstKey !== undefined) ipPps.delete(firstKey);
                }
                noteTrackedIps();
              }
              ipPps.set(ipKey, { windowStartMs: now, count: 1 });
              noteTrackedIps();
            }
          }
          try {
            // Bun returns false (no throw) when the datagram could not be handed to the OS.
            const sent = sock.send(LOGIN_PROBE_RESPONSE, srcPort, srcAddr);
            if (sent) {
              if (world) world.metrics.udpProbeReplies++;
            } else if (world) {
              world.metrics.udpSocketErrors++;
            }
          } catch {
            if (world) world.metrics.udpSocketErrors++;
          }
        }
      },
      error(_sock, err) {
        // Async transport-level socket failure (e.g. unreachable/route error). Count it; never crash.
        if (world) {
          world.metrics.udpSocketErrors++;
          world.logger.warn("udp_probe_socket_error", { error: err instanceof Error ? err : String(err) });
        } else {
          logStandaloneWarn("udp_probe_socket_error", { error: String(err) });
        }
      },
    },
  });

  // Sweep expired 1-second PPS windows so the tracker table (and its gauge) stays
  // live. Created only when per-IP tracking is enabled; unref'd so it never holds the
  // event loop. A failed sweep must never take the probe listener down.
  // sweepIntervalMs <= 0 or non-finite opts out (mirrors the `0 = disabled` convention used by rateLimits).
  const sweepEnabled = maxPpsPerIp > 0 && Number.isFinite(sweepIntervalMs) && sweepIntervalMs > 0;
  const sweepTimer =
    sweepEnabled
      ? setInterval(() => {
          try {
            const sweepNow = Date.now();
            for (const [k, v] of ipPps) {
              if (v.windowStartMs > sweepNow || sweepNow - v.windowStartMs >= 1_000) ipPps.delete(k);
            }
            noteTrackedIps();
          } catch (err) {
            const message = err instanceof Error ? err.message : String(err);
            if (world) {
              world.logger.warn("udp_probe_sweep_error", { error: message });
            } else {
              logStandaloneWarn("udp_probe_sweep_error", { error: message });
            }
          }
        }, sweepIntervalMs)
      : null;
  sweepTimer?.unref();

  let closed = false;
  return {
    port: socket.port,
    close() {
      if (closed) return;
      closed = true;
      if (sweepTimer) clearInterval(sweepTimer);
      ipPps.clear();
      noteTrackedIps();
      socket.close();
    },
  };
}

interface RelayPeer {
  address: string;
  port: number;
  lastSeen: number;
  ppsWindowStartMs: number;
  ppsCount: number;
}

/**
 * Byte-exact P2P UDP Relay matching CA.exe TW v34 (`CUDPPeer::sub_675A06` / `sub_71E510` /
 * `CUDPPeerManBase::sub_675FE5`):
 *   - Inbound datagram is an outer MTUDPBase frame whose inner bytes are:
 *     `[u32_be srcAuthKey][u32_be dstAuthKey][payload...]`
 *     where `srcAuthKey` = sender's authKey (`*(peer+80)` written via big-endian `sub_6F2630`)
 *     and `dstAuthKey` = target peer's authKey (`*(peer+84)`).
 *   - When `world` is provided, requires both `srcAuthKey` and `dstAuthKey` to be valid issued
 *     authTokens, requires an active TCP session whose IP matches the relevant UDP endpoint to register
 *     `peersByAuthKey`, bounds `peersByAuthKey` size, sweeps disconnected/expired peers periodically, and
 *     unconditionally requires both peers to belong to the same active room before forwarding.
 *   - Records/refreshes `srcAuthKey -> (srcAddr, srcPort)`.
 *   - Drops `payload[0] === 4` (relay NAT keep-alive) after updating the peer endpoint.
 *   - Otherwise strips the 8-byte routing prefix and forwards `encodeMtUdpFrame(payload)`
 *     to the registered endpoint for `dstAuthKey`.
 */
export async function startUdpRelay(
  hostname: string,
  port: number,
  world?: WorldState,
): Promise<UdpHandle> {
  const peersByAuthKey = new Map<number, RelayPeer>();
  // Peer capacity / idle TTL / sweep cadence are externalized operational caps
  // (`rateLimits.maxUdpRelayPeers` / `udpRelayPeerTtlMs` / `udpRelayPeerSweepIntervalMs`).
  const PEER_TTL_MS =
    world?.config.rateLimits.udpRelayPeerTtlMs ?? DEFAULT_RATE_LIMIT_CONFIG.udpRelayPeerTtlMs;
  const MAX_UDP_RELAY_PEERS =
    world?.config.rateLimits.maxUdpRelayPeers ?? DEFAULT_RATE_LIMIT_CONFIG.maxUdpRelayPeers;
  const SWEEP_INTERVAL_MS =
    world?.config.rateLimits.udpRelayPeerSweepIntervalMs ??
    DEFAULT_RATE_LIMIT_CONFIG.udpRelayPeerSweepIntervalMs;
  const notePeerCount = (): void => {
    if (world) world.udpRelayPeers = peersByAuthKey.size;
  };

  const hasActiveTcpSession = (authKey: number): boolean => {
    if (!world) return true;
    return world.getActiveSessionsByAuthKey(authKey).length > 0;
  };

  const findRoomForSessionIp = (
    sessions: ReturnType<WorldState["getActiveSessionsByAuthKey"]>,
    endpointIp: string,
  ): { channelId: number; roomId: number } | null => {
    const normalizedEndpointIp = normIp(endpointIp);
    for (const s of sessions) {
      if (normIp(s.remoteAddress) !== normalizedEndpointIp) continue;
      if ((s.service === "channel" || s.service === "square") && s.roomId !== null) {
        return { channelId: s.roomChannelId ?? s.channelId, roomId: s.roomId };
      }
    }
    return null;
  };

  const findRoomForAuthKey = (authKey: number, endpointIp: string): { channelId: number; roomId: number } | null => {
    if (!world) return null;
    return findRoomForSessionIp(world.getActiveSessionsByAuthKey(authKey), endpointIp);
  };

  const socket = await Bun.udpSocket({
    hostname,
    port,
    binaryType: "uint8array",
    socket: {
      data(sock, buf, srcPort, srcAddr, flags) {
        // Kernel truncated the datagram (MSG_TRUNC): never attempt to parse a partial datagram.
        if (flags?.truncated) {
          if (world) world.metrics.udpPacketsDropped++;
          return;
        }
        const drop = (): void => {
          if (world) world.metrics.udpPacketsDropped++;
        };
        // Minimum valid relay datagram: frameLen(1) + 8-byte routing header + >=1 payload byte + CRC8(1).
        if (buf.byteLength < 11 || buf.byteLength > MAX_UDP_DATAGRAM_BYTES) {
          drop();
          return;
        }
        const bytes = new Uint8Array(buf.buffer, buf.byteOffset, buf.byteLength);
        const decoded = decodeMtUdpFramesDetailed(bytes);
        if (!decoded) {
          drop();
          return;
        }
        if (decoded.consumedBytes < bytes.length) {
          // Trailing bytes were truncated/CRC-invalid; the valid frames below are still served, but count the anomaly.
          drop();
        }
        const frames = decoded.frames;
        const now = Date.now();
        const srcIp = normIp(srcAddr);
        const relayOneFrame = (frameInner: Uint8Array): void => {
          // Relay routing header is 8 bytes (2 x u32_be); anything shorter carries no payload.
          if (frameInner.length < 9) {
            drop();
            return;
          }
          const dv = new DataView(frameInner.buffer, frameInner.byteOffset, frameInner.byteLength);
          const srcAuthKey = dv.getUint32(0, false); // big-endian (sub_6F2630)
          const dstAuthKey = dv.getUint32(4, false); // big-endian (sub_6F2630)
          const payload = frameInner.subarray(8);
          if (srcAuthKey === 0) {
            drop();
            return;
          }

          let srcRoom: { channelId: number; roomId: number } | null = null;
          if (world) {
            const srcTok = world.getValidAuthToken(srcAuthKey, now);
            if (!srcTok) {
              drop();
              return;
            }
            // O(1) indexed lookup: require an active non-closed TCP session holding srcAuthKey matching UDP source IP.
            // Rejecting unattached/logged-out tokens prevents both 24h open-relay tunneling and peer-table pollution.
            const srcSessions = world.getActiveSessionsByAuthKey(srcAuthKey);
            let matchedSessionIp = false;
            for (const s of srcSessions) {
              if (normIp(s.remoteAddress) !== srcIp) continue;
              matchedSessionIp = true;
              if (!srcRoom && (s.service === "channel" || s.service === "square") && s.roomId !== null) {
                srcRoom = { channelId: s.roomChannelId ?? s.channelId, roomId: s.roomId };
              }
            }
            if (!matchedSessionIp) {
              drop();
              return;
            }
          }

          const existingPeer = peersByAuthKey.get(srcAuthKey);
          if (existingPeer && existingPeer.lastSeen > now) {
            existingPeer.lastSeen = now;
          }
          if (
            existingPeer &&
            now - existingPeer.lastSeen <= PEER_TTL_MS &&
            normIp(existingPeer.address) !== srcIp
          ) {
            drop();
            return;
          }
          if (!existingPeer && peersByAuthKey.size >= MAX_UDP_RELAY_PEERS) {
            for (const [k, p] of peersByAuthKey) {
              if (p.lastSeen > now) p.lastSeen = now;
              if (
                now - p.lastSeen > PEER_TTL_MS ||
                (world && (!world.getValidAuthToken(k, now) || !hasActiveTcpSession(k)))
              ) {
                peersByAuthKey.delete(k);
              }
            }
            notePeerCount();
            if (peersByAuthKey.size >= MAX_UDP_RELAY_PEERS) {
              drop();
              return;
            }
          }
          const inSameWindow =
            existingPeer !== undefined &&
            now >= existingPeer.ppsWindowStartMs &&
            now - existingPeer.ppsWindowStartMs < 1_000;
          const ppsWindowStartMs = inSameWindow ? existingPeer.ppsWindowStartMs : now;
          const ppsCount = inSameWindow ? existingPeer.ppsCount + 1 : 1;
          const maxPps = world?.config.rateLimits.maxUdpPacketsPerSec ?? 0;
          if (maxPps > 0 && ppsCount > maxPps) {
            if (existingPeer) {
              existingPeer.ppsWindowStartMs = ppsWindowStartMs;
              existingPeer.ppsCount = ppsCount;
            }
            drop();
            return;
          }
          peersByAuthKey.set(srcAuthKey, {
            address: srcAddr,
            port: srcPort,
            lastSeen: now,
            ppsWindowStartMs,
            ppsCount,
          });
          notePeerCount();

          // CUDPPeerManBase type=4 keep-alive: acknowledge silently after registering endpoint
          if (payload[0] === 4) {
            return;
          }

          if (dstAuthKey === 0 || dstAuthKey === srcAuthKey) {
            drop();
            return;
          }
          if (world && !world.getValidAuthToken(dstAuthKey, now)) {
            drop();
            return;
          }

          const dst = peersByAuthKey.get(dstAuthKey);
          if (!dst) {
            drop();
            return;
          }
          if (dst.lastSeen > now) {
            dst.lastSeen = now;
          } else if (now - dst.lastSeen > PEER_TTL_MS) {
            peersByAuthKey.delete(dstAuthKey);
            notePeerCount();
            drop();
            return;
          }
          if (normIp(dst.address) === srcIp && dst.port === srcPort) {
            drop();
            return;
          }

          if (world) {
            const dstRoom = findRoomForAuthKey(dstAuthKey, dst.address);
            if (
              !srcRoom ||
              !dstRoom ||
              srcRoom.channelId !== dstRoom.channelId ||
              srcRoom.roomId !== dstRoom.roomId
            ) {
              drop();
              return;
            }
          }

          // Strip 8-byte routing header and wrap payload in outer MTUDPBase frame (sub_675FE5)
          try {
            // Bun returns false (no throw) when the datagram could not be handed to the OS.
            const sent = sock.send(encodeMtUdpFrame(payload), dst.port, dst.address);
            if (sent) {
              if (world) world.metrics.udpPacketsRelayed++;
            } else {
              drop();
              if (world) world.metrics.udpSocketErrors++;
            }
          } catch {
            drop();
            if (world) world.metrics.udpSocketErrors++;
          }
        };
        for (const frameInner of frames) {
          try {
            relayOneFrame(frameInner);
          } catch {
            // A single malformed frame must never take down the UDP relay listener.
            drop();
            if (world) world.metrics.udpSocketErrors++;
          }
        }
      },
      error(_sock, err) {
        // Async transport-level socket failure. Count it; never crash the relay listener.
        if (world) {
          world.metrics.udpSocketErrors++;
          world.logger.warn("udp_relay_socket_error", { error: err instanceof Error ? err : String(err) });
        } else {
          logStandaloneWarn("udp_relay_socket_error", { error: String(err) });
        }
      },
    },
  });

  // Start sweep timer only after socket binds so failed binds (e.g. EADDRINUSE) never leak a timer.
  const cleanupTimer = setInterval(() => {
    try {
      const now = Date.now();
      for (const [authKey, peer] of peersByAuthKey) {
        if (peer.lastSeen > now) peer.lastSeen = now;
        if (
          now - peer.lastSeen > PEER_TTL_MS ||
          (world && (!world.getValidAuthToken(authKey, now) || !hasActiveTcpSession(authKey)))
        ) {
          peersByAuthKey.delete(authKey);
        }
      }
      notePeerCount();
    } catch (err) {
      // A failed sweep must never take down the UDP relay listener; the next interval retries.
      const message = err instanceof Error ? err.message : String(err);
      if (world) {
        world.logger.warn("udp_relay_sweep_error", { error: message });
      } else {
        logStandaloneWarn("udp_relay_sweep_error", { error: message });
      }
    }
  }, SWEEP_INTERVAL_MS);
  cleanupTimer.unref();

  let closed = false;
  return {
    port: socket.port,
    close() {
      if (closed) return;
      closed = true;
      clearInterval(cleanupTimer);
      peersByAuthKey.clear();
      notePeerCount();
      socket.close();
    },
  };
}
