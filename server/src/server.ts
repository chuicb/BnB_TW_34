/**
 * Full BnB TW v34 Server Suite orchestrator.
 *
 * Launches all 6 listeners in a single lightweight Bun process:
 *   1. Login TCP         (:3838)
 *   2. Login UDP Probe   (:3839)
 *   3. Channel/Game TCP  (:3840)
 *   4. Shop/Market TCP   (:3841)
 *   5. Square TCP        (:3842)
 *   6. P2P UDP Relay     (:3850)
 */

import { createHash, timingSafeEqual } from "node:crypto";
import type { TCPSocketListener } from "bun";
import { MAX_CLIENT_CHANNELS } from "./codec/channelIdentity.ts";
import { PROTOCOL_VERSION, type ServerConfig } from "./config.ts";
import { encodeMultisvrAsset } from "./data/catalogs.ts";
import { GameDatabase } from "./db/database.ts";
import { sendSystemNotice } from "./handlers/common.ts";
import { broadcastRoomDelete, leaveCurrentRoom, sweepIdleRoomHosts } from "./handlers/room.ts";
import { dispatchClientPacket } from "./handlers/router.ts";
import { syncCharacterCustomTitle, syncOnlineCharacterInventory } from "./handlers/shop.ts";
import { abortIncomingCoupleProposals } from "./handlers/social.ts";
import { leaveSquare, pruneExpiredDominoes } from "./handlers/square.ts";
import { ClientSession, type ServiceKind, type SessionSocketData } from "./net/session.ts";
import { startLoginUdpProbe, startUdpRelay, type UdpHandle } from "./net/udp.ts";
import { SQUARE_RESERVATION_TTL_MS, WorldState } from "./state/world.ts";
import { normIp } from "./util/net.ts";
import { MAX_BROADCAST_TEXT_LEN } from "./util/text.ts";

export interface RunningServer {
  config: ServerConfig;
  db: GameDatabase;
  world: WorldState;
  ports: {
    loginTcp: number;
    loginUdp: number;
    channelTcp: number;
    shopTcp: number;
    squareTcp: number;
    udpRelay: number;
    metricsHttp?: number;
  };
  /** Broadcast a sanitized S->C 21(0) system notice to all active authenticated non-login sessions. */
  broadcastNotice(text: string): number;
  /** Broadcast optional notice, flush pending TX queues, wait briefly if clients are active, then stop. */
  gracefulStop(opts?: { notice?: string; drainMs?: number }): Promise<void>;
  /** Immediately tear down all listeners, sessions, timers, and WAL checkpoint + close DB (idempotent). */
  stop(): void;
}

export async function startBnbServer(config: ServerConfig): Promise<RunningServer> {
  // Fail before opening SQLite or listeners; sub_65D3FB allocates only 1024 entries.
  if (config.channels.length > MAX_CLIENT_CHANNELS) {
    throw new Error(`channels exceeds client limit of ${MAX_CLIENT_CHANNELS}`);
  }
  const db = new GameDatabase(config.dbPath, {
    seedWelcomeCoupon: config.seedWelcomeCoupon,
    welcomeCoupon: config.welcomeCoupon,
    argon2MemoryKb: config.argon2MemoryKb,
    argon2TimeCost: config.argon2TimeCost,
    starterLucci: config.economy.starterLucci,
    starterCash: config.economy.starterCash,
    expPerLevel: config.economy.expPerLevel,
    starterItems: config.starterItems,
    busyTimeoutMs: config.economy.dbBusyTimeoutMs,
  });
  let world: WorldState;
  try {
    world = new WorldState(config, db);
    if (config.strictMapTileValidation && config.assetsDir) {
      try {
        const count = await world.loadMapDestructibleGrids(config.assetsDir);
        world.logger.info("map_tile_grids_loaded", {
          count,
          assetsDir: config.assetsDir,
        });
      } catch (err) {
        world.logger.warn(
          "Failed loading map tile grids (falling back to non-grid C->S 134 bounds)",
          {
            assetsDir: config.assetsDir,
            error: err instanceof Error ? err.message : String(err),
          },
        );
      }
    }
  } catch (err) {
    try {
      db.close();
    } catch {
      // ignore close race
    }
    throw err;
  }
  const listeners: Array<TCPSocketListener<SessionSocketData>> = [];
  let draining = false;
  let stopped = false;

  const listenTcp = (service: ServiceKind, port: number): TCPSocketListener<SessionSocketData> => {
    const listener = Bun.listen<SessionSocketData>({
      hostname: config.bindHost,
      port,
      socket: {
        open(socket) {
          if (draining || stopped) {
            world.metrics.tcpConnectionsRejected++;
            try {
              socket.end();
            } catch {
              // ignore close race
            }
            return;
          }
          if (config.maxConnections > 0) {
            let activeConns = 0;
            for (const s of world.sessions) {
              if (!s.closed) activeConns++;
            }
            if (activeConns >= config.maxConnections) {
              world.metrics.tcpConnectionsRejected++;
              try {
                socket.end();
              } catch {
                // ignore close race
              }
              return;
            }
          }
          if (config.maxConnectionsPerIp > 0) {
            const clientIp = normIp(socket.remoteAddress ?? "");
            if (clientIp) {
              let sameIp = 0;
              for (const s of world.sessions) {
                if (s.closed) continue;
                if (normIp(s.remoteAddress) === clientIp) {
                  sameIp++;
                  if (sameIp >= config.maxConnectionsPerIp) {
                    world.metrics.tcpConnectionsRejected++;
                    try {
                      socket.end();
                    } catch {
                      // ignore close race
                    }
                    return;
                  }
                }
              }
            }
          }
          world.metrics.tcpConnectionsAccepted++;
          // initKey MUST be in 0..15 (CA.exe verifies `key < 16` in CPacketSocket!)
          const rnd = new Uint32Array(2);
          crypto.getRandomValues(rnd);
          const initKey = rnd[0]! & 0x0f;
          const newSessionKey = ((rnd[1]! & 0x7fffffff) || 1) >>> 0;
          const session = new ClientSession(service, socket, initKey, (closedSession) => {
            // Defer cleanup to a microtask so self-closing TX backpressure/write errors inside
            // broadcast loops release world/room/square slots immediately without mutating active
            // iteration sets; already-cleaned sessions short-circuit in world.removeSession().
            // Isolated in try/catch: cleanupSession reaches leaveCurrentRoom/leaveSquare, which may
            // touch SQLite (match settlement) — a DB failure must not kill the whole process.
            queueMicrotask(() => {
              if (stopped) return;
              try {
                cleanupSession(world, closedSession);
              } catch (err) {
                world.logger.error("tcp.cleanup_error", {
                  service,
                  sessionId: closedSession.id,
                  error: err instanceof Error ? err.message : String(err),
                });
                // Last-resort teardown so a failed cleanup cannot leak the socket/session slot.
                try {
                  world.removeSession(closedSession);
                } catch {
                  // ignore secondary teardown failure (e.g. a broken world state)
                }
                closedSession.closed = true;
                closedSession.clearTxQueue();
              }
            });
          });
          session.onOversizedPacketDropped = (bytes) => {
            world.metrics.oversizedPacketsDropped++;
            world.logger.warn("net.packet_too_large_dropped", {
              service,
              sessionId: session.id,
              bytes,
            });
          };
          socket.data = { session };
          world.sessions.add(session);
          session.sendConnect(newSessionKey, service === "login" ? config.motd : "");
          world.logger.debug("tcp.connected", {
            service,
            sessionId: session.id,
            remote: session.remoteAddress,
          });
        },
        data(socket, chunk) {
          const session = socket.data?.session;
          if (!session || session.closed) return;
          session.lastActivityAt = Date.now();
          const bytes = new Uint8Array(chunk.buffer, chunk.byteOffset, chunk.byteLength);
          let payloads: Uint8Array[];
          try {
            payloads = session.codec.pushClientBytes(bytes);
          } catch (err) {
            world.metrics.framingErrors++;
            world.logger.debug("tcp.framing_error", {
              service,
              sessionId: session.id,
              error: err instanceof Error ? err.message : String(err),
            });
            session.close();
            try {
              cleanupSession(world, session);
            } catch (cleanupErr) {
              world.logger.error("tcp.framing_cleanup_error", {
                service,
                sessionId: session.id,
                error: cleanupErr instanceof Error ? cleanupErr.message : String(cleanupErr),
              });
            }
            return;
          }
          for (const payload of payloads) {
            if (session.closed) break;
            const enqueued = session.enqueueDispatch(
              () => dispatchClientPacket(world, session, payload),
              (err) => {
                // Malformed length prefixes in client packets raise RangeError; suppress noisy stack floods unless verbose.
                if (err instanceof RangeError) {
                  world.metrics.malformedPackets++;
                  world.logger.debug("packet.malformed", {
                    service,
                    sessionId: session.id,
                    error: err.message,
                  });
                  return;
                }
                world.metrics.handlerErrors++;
                world.logger.error("packet.handler_error", {
                  service,
                  sessionId: session.id,
                  error: err instanceof Error ? err.message : String(err),
                });
              },
            );
            if (!enqueued) {
              try {
                cleanupSession(world, session);
              } catch (cleanupErr) {
                world.logger.error("tcp.overflow_cleanup_error", {
                  service,
                  sessionId: session.id,
                  error: cleanupErr instanceof Error ? cleanupErr.message : String(cleanupErr),
                });
              }
              break;
            }
            world.metrics.packetsDispatched++;
          }
        },
        drain(socket) {
          socket.data?.session?.flushPending();
        },
        close(socket) {
          try {
            cleanupSession(world, socket.data?.session);
          } catch (err) {
            // Socket close callbacks reach match-settlement DB paths; never kill the process here.
            world.logger.error("tcp.close_cleanup_error", {
              service,
              sessionId: socket.data?.session?.id ?? null,
              error: err instanceof Error ? err.message : String(err),
            });
          }
        },
        error(socket, err) {
          world.logger.debug("tcp.socket_error", {
            service,
            sessionId: socket.data?.session?.id ?? null,
            error: err.message,
          });
          try {
            cleanupSession(world, socket.data?.session);
          } catch (cleanupErr) {
            world.logger.error("tcp.error_cleanup_error", {
              service,
              sessionId: socket.data?.session?.id ?? null,
              error: cleanupErr instanceof Error ? cleanupErr.message : String(cleanupErr),
            });
          }
        },
      },
    });
    listeners.push(listener);
    return listener;
  };

  let loginUdp: UdpHandle | null = null;
  let udpRelay: UdpHandle | null = null;
  let orphanReapTimer: ReturnType<typeof setInterval> | null = null;
  let idleTimer: ReturnType<typeof setInterval> | null = null;
  let maintenanceTimer: ReturnType<typeof setInterval> | null = null;
  let metricsServer: ReturnType<typeof Bun.serve> | null = null;
  let gracefulStopPromise: Promise<void> | null = null;
  let gracefulDrainTimer: ReturnType<typeof setTimeout> | null = null;
  let resolveGracefulStop: (() => void) | null = null;

  const broadcastNotice = (text: string): number => {
    if (stopped) return 0;
    const clean = text.replace(/[\x00-\x1f\x7f]/g, "").trim().slice(0, MAX_BROADCAST_TEXT_LEN);
    if (!clean) return 0;
    let delivered = 0;
    for (const s of [...world.sessions]) {
      if (!world.isActiveGameplaySession(s)) {
        continue;
      }
      sendSystemNotice(s, clean, 0);
      s.flushPending();
      delivered++;
    }
    return delivered;
  };

  const stopAll = (): void => {
    if (stopped) return;
    stopped = true;
    if (gracefulDrainTimer) {
      clearTimeout(gracefulDrainTimer);
      gracefulDrainTimer = null;
    }
    if (orphanReapTimer) clearInterval(orphanReapTimer);
    if (idleTimer) clearInterval(idleTimer);
    if (maintenanceTimer) clearInterval(maintenanceTimer);
    try {
      metricsServer?.stop(true);
    } catch {
      // ignore close race
    }
    for (const s of [...world.sessions]) {
      // Close socket BEFORE cleanupSession so room/square leave broadcasts don't enqueue onto dying sockets.
      try {
        s.close();
        cleanupSession(world, s);
      } catch (err) {
        // One broken session must not abort shutdown of the remaining sessions or skip db.close().
        world.logger.warn("stop_cleanup_error", {
          sessionId: s.id,
          error: err instanceof Error ? err.message : String(err),
        });
        try {
          world.removeSession(s);
          s.closed = true;
          s.clearTxQueue();
        } catch {
          // ignore secondary teardown failure during shutdown
        }
      }
    }
    world.clearAllTimers();
    for (const l of listeners) {
      try {
        l.stop(true);
      } catch {
        // ignore close race
      }
    }
    try {
      loginUdp?.close();
    } catch {
      // ignore close race
    }
    try {
      udpRelay?.close();
    } catch {
      // ignore close race
    }
    try {
      db.close();
    } catch {
      // ignore close race
    }
    const done = resolveGracefulStop;
    resolveGracefulStop = null;
    done?.();
  };

  try {
    const loginTcp = listenTcp("login", config.loginPort);
    const channelTcp = listenTcp("channel", config.channelPort);
    const shopTcp = listenTcp("shop", config.shopPort);
    const squareTcp = listenTcp("square", config.squarePort);

    loginUdp = await startLoginUdpProbe(
      config.bindHost,
      config.loginUdpPort,
      config.rateLimits.maxUdpProbePacketsPerSec,
      world,
      config.rateLimits.udpProbeSweepIntervalMs,
    );
    udpRelay = await startUdpRelay(config.bindHost, config.udpRelayPort, world);

    // Sync actual bound ports (supports ephemeral port 0 in tests!)
    config.loginPort = loginTcp.port;
    config.loginUdpPort = loginUdp.port;
    config.channelPort = channelTcp.port;
    config.shopPort = shopTcp.port;
    config.squarePort = squareTcp.port;
    config.udpRelayPort = udpRelay.port;
    world.ssdAssets.multisvr = encodeMultisvrAsset(config.publicIp, config.loginPort);

    const metricsTokenDigest = config.metricsToken
      ? createHash("sha256").update(config.metricsToken, "utf8").digest()
      : null;
    const securityHeaders = {
      "cache-control": "no-store",
      "x-content-type-options": "nosniff",
    };
    const isMetricsAuthorized = (req: Request): boolean => {
      if (!metricsTokenDigest) return true;
      const auth = req.headers.get("authorization") ?? "";
      if (!auth.startsWith("Bearer ")) return false;
      const provided = auth.slice(7);
      if (!provided) return false;
      const providedDigest = createHash("sha256").update(provided, "utf8").digest();
      return timingSafeEqual(metricsTokenDigest, providedDigest);
    };

    metricsServer =
      config.metricsPort >= 0
        ? Bun.serve({
            hostname: config.metricsHost,
            port: config.metricsPort,
            fetch(req) {
              if (req.method !== "GET" && req.method !== "HEAD") {
                return new Response("Method Not Allowed", {
                  status: 405,
                  headers: { ...securityHeaders, allow: "GET, HEAD" },
                });
              }
              let url: URL;
              try {
                url = new URL(req.url);
              } catch {
                return new Response("Bad Request", { status: 400, headers: securityHeaders });
              }
              if (url.pathname === "/health" || url.pathname === "/healthz") {
                let snap;
                try {
                  snap = world.getMetricsSnapshot();
                } catch (err) {
                  world.logger.error("metrics.health_snapshot_failed", {
                    error: err instanceof Error ? err.message : String(err),
                  });
                  return new Response("Internal Server Error", { status: 500, headers: securityHeaders });
                }
                const isDraining = draining || stopped;
                // Liveness payload is minimal for unauthenticated callers; operational detail (uptime/sessions/rooms/
                // activeMatches) requires the same Bearer token as /metrics when one is configured. The probe surface
                // needed by Docker HEALTHCHECK / load balancers (`status` + `protocolVersion`) stays unauthenticated.
                const includeDetail = !metricsTokenDigest || isMetricsAuthorized(req);
                const body = includeDetail
                  ? {
                      status: isDraining ? "draining" : snap.status,
                      protocolVersion: PROTOCOL_VERSION,
                      uptimeSec: snap.uptimeSec,
                      sessions: snap.sessions,
                      rooms: snap.rooms,
                      activeMatches: snap.activeMatches,
                    }
                  : {
                      status: isDraining ? "draining" : snap.status,
                      protocolVersion: PROTOCOL_VERSION,
                    };
                return Response.json(body, { status: isDraining ? 503 : 200, headers: securityHeaders });
              }
              if (url.pathname === "/metrics") {
                if (!isMetricsAuthorized(req)) {
                  return new Response("Unauthorized", {
                    status: 401,
                    headers: { ...securityHeaders, "www-authenticate": 'Bearer realm="bnb-metrics"' },
                  });
                }
                if (url.searchParams.get("format") === "prom") {
                  try {
                    return new Response(world.formatPrometheusMetrics(), {
                      headers: {
                        ...securityHeaders,
                        "content-type": "text/plain; version=0.0.4; charset=utf-8",
                      },
                    });
                  } catch (err) {
                    world.logger.error("metrics.prometheus_render_failed", {
                      error: err instanceof Error ? err.message : String(err),
                    });
                    return new Response("Internal Server Error", { status: 500, headers: securityHeaders });
                  }
                }
                try {
                  return Response.json(world.getMetricsSnapshot(), { headers: securityHeaders });
                } catch (err) {
                  world.logger.error("metrics.json_snapshot_failed", {
                    error: err instanceof Error ? err.message : String(err),
                  });
                  return new Response("Internal Server Error", { status: 500, headers: securityHeaders });
                }
              }
              return new Response("Not Found", { status: 404, headers: securityHeaders });
            },
          })
        : null;

    // Reap orphaned empty rooms, stale reservations, auth tokens & rate-limit maps independent of idleTimeoutMs.
    // Interval is operator-tunable (`BNB_ORPHAN_REAP_INTERVAL_MS` / `server.orphanReapIntervalMs`, default 15s; 0 = disabled).
    orphanReapTimer =
      config.orphanReapIntervalMs > 0
        ? setInterval(() => {
            try {
              const now = Date.now();
              world.reapOrphanRooms(SQUARE_RESERVATION_TTL_MS, now, (rm) => {
                broadcastRoomDelete(world, rm.channelId, rm.roomId, rm.roomKey);
              });
              world.pruneStaleAuthTokens(now);
              world.pruneRateLimitTrackers(now);
              pruneExpiredDominoes(world, now);
              sweepIdleRoomHosts(world, now);
            } catch (err) {
              // A failed reaper tick must never take down the process; the next interval retries.
              world.logger.warn("orphan_reap.failed", {
                error: err instanceof Error ? err.message : String(err),
              });
            }
          }, Math.max(1_000, config.orphanReapIntervalMs))
        : null;
    orphanReapTimer?.unref();

    idleTimer =
      config.idleTimeoutMs > 0
        ? setInterval(() => {
            const now = Date.now();
            const cutoff = now - config.idleTimeoutMs;
            for (const s of [...world.sessions]) {
              if (s.closed) continue;
              try {
                if (s.lastActivityAt > now) s.lastActivityAt = now;
                else if (s.lastActivityAt < cutoff) {
                  s.close();
                  cleanupSession(world, s);
                }
              } catch (err) {
                // One broken session must not abort the idle sweep for every other peer.
                world.logger.warn("idle_sweep.session_error", {
                  sessionId: s.id,
                  error: err instanceof Error ? err.message : String(err),
                });
              }
            }
          }, Math.max(1000, Math.min(30_000, Math.floor(config.idleTimeoutMs / 2))))
        : null;
    idleTimer?.unref();

    // Optional periodic DB maintenance sweep (0 = disabled; avoids surprise background writes in tests).
    maintenanceTimer =
      config.maintenanceIntervalMs > 0
        ? setInterval(() => {
            try {
              const now = Date.now();
              const { summary, reclaimedSellerIds, prunedInventoryCharIds } = db.runMaintenanceWithAffected(
                now,
                undefined,
                world.stackableItemIds,
              );
              world.metrics.maintenanceRuns++;
              const syncCharIds = new Set<number>([...reclaimedSellerIds, ...prunedInventoryCharIds]);
              for (const charId of prunedInventoryCharIds) {
                syncCharacterCustomTitle(world, charId, now, { onlyIfNoMatchingTicket: true });
              }
              for (const charId of syncCharIds) {
                syncOnlineCharacterInventory(world, charId);
              }
              if (
                summary.marketReclaimed > 0 ||
                summary.expiredItemsPruned > 0 ||
                summary.expiredGiftsPruned > 0 ||
                summary.staleQmarkPruned > 0
              ) {
                world.logger.info("maintenance.completed", { ...summary });
              }
            } catch (err) {
              world.logger.warn("maintenance.failed", {
                error: err instanceof Error ? err.message : String(err),
              });
            }
          }, Math.max(50, config.maintenanceIntervalMs))
        : null;
    maintenanceTimer?.unref();

    const gracefulStop = (opts?: { notice?: string; drainMs?: number }): Promise<void> => {
      if (stopped) return Promise.resolve();
      if (gracefulStopPromise) return gracefulStopPromise;
      draining = true;
      const drainMs = Number.isFinite(opts?.drainMs)
        ? Math.min(5_000, Math.max(0, Math.trunc(opts!.drainMs!)))
        : 150;
      const notified = opts?.notice ? broadcastNotice(opts.notice) : 0;
      let hasActiveSession = notified > 0;
      for (const s of [...world.sessions]) {
        if (s.closed) continue;
        s.flushPending();
        hasActiveSession = true;
      }
      if (!hasActiveSession || drainMs === 0) {
        stopAll();
        gracefulStopPromise = Promise.resolve();
        return gracefulStopPromise;
      }
      gracefulStopPromise = new Promise<void>((resolve) => {
        resolveGracefulStop = resolve;
        gracefulDrainTimer = setTimeout(() => {
          gracefulDrainTimer = null;
          stopAll();
        }, drainMs);
        gracefulDrainTimer.unref?.();
      });
      return gracefulStopPromise;
    };

    return {
      config,
      db,
      world,
      ports: {
        loginTcp: loginTcp.port,
        loginUdp: loginUdp.port,
        channelTcp: channelTcp.port,
        shopTcp: shopTcp.port,
        squareTcp: squareTcp.port,
        udpRelay: udpRelay.port,
        ...(metricsServer?.port !== undefined ? { metricsHttp: metricsServer.port } : {}),
      },
      broadcastNotice,
      gracefulStop,
      stop: stopAll,
    };
  } catch (err) {
    stopAll();
    throw err;
  }
}

function cleanupSession(world: WorldState, session: ClientSession | undefined): void {
  if (!session) return;
  if (!world.removeSession(session)) return;
  session.closed = true;
  session.clearTxQueue();
  // Notify any pending couple proposers that the target disconnected (SC 252 sub_63FD1D: u8 pIdx, u8 15, str nick, str "").
  abortIncomingCoupleProposals(world, session);
  // Clear outbound pending couple proposals & guild invites only for characters with no remaining
  // active gameplay session (closing a secondary login/shop socket must not drop a live channel
  // proposal, while a leftover detached socket after C->S 12 / 368 / 389 must not keep one alive).
  if (session.players.length > 0) {
    const offlineIds = new Set<number>();
    for (const pl of session.players) {
      if (!world.findActiveGameplay(pl.character.id)) {
        offlineIds.add(pl.character.id);
      }
    }
    if (offlineIds.size > 0) {
      for (const other of world.sessions) {
        if (other.pendingGuildInvite && offlineIds.has(other.pendingGuildInvite.fromCharId)) {
          other.pendingGuildInvite = null;
        }
        for (const [targetId, prop] of other.pendingProposals.entries()) {
          if (offlineIds.has(prop.fromCharId)) {
            other.pendingProposals.delete(targetId);
          }
        }
      }
    }
  }
  session.pendingGuildInvite = null;
  session.pendingPkChallenges.clear();
  session.invitedRooms.clear();
  session.prevRoomId = 0;
  session.prevRoomKey = 0;
  if (session.roomId !== null) {
    leaveCurrentRoom(world, session);
  }
  if (session.service === "square" || session.squareSlot >= 0) {
    leaveSquare(world, session);
  }
  world.logger.debug("tcp.disconnected", {
    service: session.service,
    sessionId: session.id,
  });
}
