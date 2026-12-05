/**
 * MTUDPBase framing, Login UDP Probe Server (port + 1), and 8-byte Header UDP P2P Relay Server.
 *
 * Verified directly against CA.exe TW v34 (see docs/packets/08_UDP_P2P_AND_SYNC.md):
 *   Frame layout:  [u8 frameLen (= N + 1)][payload (N bytes)][u8 CRC8(0, frame[0..N])]
 *   Login probe:   C->S  03 00 05 a6   ->   S->C  03 00 02 b3
 *   Relay prefix:  [u32 headerA][u32 headerB][MTUDPBase frame]
 */

import { crc8 } from "../crypto/crc.ts";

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

export interface UdpHandle {
  port: number;
  close(): void;
}

/**
 * Start Login UDP Probe responder on loginPort + 1 (default 3839).
 * Replies `03 00 02 b3` whenever a valid `03 00 05 a6` probe arrives.
 */
export async function startLoginUdpProbe(hostname: string, port: number): Promise<UdpHandle> {
  const socket = await Bun.udpSocket({
    hostname,
    port,
    socket: {
      data(sock, buf, srcPort, srcAddr) {
        const bytes = new Uint8Array(buf.buffer, buf.byteOffset, buf.byteLength);
        const payload = decodeMtUdpFrame(bytes);
        if (!payload || payload.length < 2) return;
        const op = (payload[0]! << 8) | payload[1]!;
        if (op === 5) {
          sock.send(LOGIN_PROBE_RESPONSE, srcPort, srcAddr);
        }
      },
    },
  });

  return {
    port: socket.port,
    close() {
      socket.close();
    },
  };
}

interface RelayPeer {
  key: string;
  address: string;
  port: number;
  lastSeen: number;
}

/**
 * Lightweight P2P UDP Relay supporting CA.exe's 8-byte [headerA (u32)][headerB (u32)][MTUDPBase frame]
 * format as well as type=4 NAT keep-alive packets.
 *
 * Groups peers by `headerA` (roomId / relay group key) and forwards each valid datagram
 * to all other active peers sharing the same `headerA`.
 */
export async function startUdpRelay(hostname: string, port: number): Promise<UdpHandle> {
  const groups = new Map<number, Map<string, RelayPeer>>();
  const PEER_TTL_MS = 60_000;

  const cleanupTimer = setInterval(() => {
    const now = Date.now();
    for (const [groupId, peers] of groups) {
      for (const [k, peer] of peers) {
        if (now - peer.lastSeen > PEER_TTL_MS) peers.delete(k);
      }
      if (peers.size === 0) groups.delete(groupId);
    }
  }, 15_000);
  cleanupTimer.unref();

  const socket = await Bun.udpSocket({
    hostname,
    port,
    socket: {
      data(sock, buf, srcPort, srcAddr) {
        if (buf.byteLength < 10) return;
        const bytes = new Uint8Array(buf.buffer, buf.byteOffset, buf.byteLength);
        const dv = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
        const headerA = dv.getUint32(0, true);
        const inner = bytes.subarray(8);
        const payload = decodeMtUdpFrame(inner);
        if (!payload) return;

        let peers = groups.get(headerA);
        if (!peers) {
          peers = new Map();
          groups.set(headerA, peers);
        }
        const peerKey = `${srcAddr}:${srcPort}`;
        peers.set(peerKey, { key: peerKey, address: srcAddr, port: srcPort, lastSeen: Date.now() });

        // CUDPPeerManBase type=4 keep-alive: acknowledge silently without broadcast
        if (payload.length >= 1 && payload[0] === 4) {
          return;
        }

        // Forward to all other peers in the same relay group
        for (const [k, peer] of peers) {
          if (k === peerKey) continue;
          sock.send(bytes, peer.port, peer.address);
        }
      },
    },
  });

  return {
    port: socket.port,
    close() {
      clearInterval(cleanupTimer);
      socket.close();
    },
  };
}
