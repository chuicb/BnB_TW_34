/**
 * Per-connection TCP session wrapping Bun.Socket and ServerFrameCodec.
 */

import type { Socket } from "bun";
import { PacketWriter } from "../codec/packet.ts";
import { buildConnectPayload } from "../codec/structs.ts";
import { ServerFrameCodec } from "../crypto/framing.ts";
import type { AccountRow, CharacterRow } from "../db/database.ts";

export type ServiceKind = "login" | "channel" | "shop" | "square";

export interface AuthenticatedPlayer {
  authKey: number;
  account: AccountRow;
  character: CharacterRow;
}

export interface ExchangeOffer {
  lucci: number;
  items: Array<{ itemUid: number; itemId: number; quantity: number; expireDate: Date | null }>;
  locked: boolean;
  confirmed: boolean;
}

export interface PendingCoupleProposal {
  fromCharId: number;
  fromPlayerIdx: number;
  fromName: string;
  message: string;
  ringType: number;
}

export interface PendingGuildInvite {
  guildId: number;
  fromCharId: number;
  fromName: string;
  targetCharId?: number;
  targetName?: string;
  issuedAt: number;
}

export interface SessionSocketData {
  session: ClientSession;
}

let nextSessionId = 1;
/** Maximum queued unsent TX bytes per socket before disconnecting a stalled peer (4 MiB). */
export const MAX_PENDING_TX_BYTES = 4 * 1024 * 1024;
/** Maximum queued FIFO packet handlers per socket before disconnecting a flooding peer. */
export const MAX_DISPATCH_QUEUE_DEPTH = 256;

export class ClientSession {
  public readonly id: number;
  public readonly service: ServiceKind;
  public readonly socket: Socket<SessionSocketData>;
  public readonly codec: ServerFrameCodec;
  public readonly remoteAddress: string;
  public closed = false;
  public lastActivityAt = Date.now();
  public lastMegaphoneAt = 0;
  public lastReportAt = 0;
  public lastSquareRoomAt = 0;
  private pendingWrites: Uint8Array[] = [];
  private pendingHead = 0;
  private pendingBytes = 0;
  private dispatchChain: Promise<void> | null = null;
  private dispatchDepth = 0;
  private readonly onClose?: (session: ClientSession) => void;

  /** Authenticated 1P (and optional 2P) players bound to this connection. */
  public players: AuthenticatedPlayer[] = [];

  /** Current channel assignment (when on channel/game/shop/square). */
  public channelId = 0;
  public channelType = 43;

  /** Active room / slot when inside CPrepareStage, CGameStage, CChattingStage, or CExchangeStage. */
  public roomId: number | null = null;
  /** Authoritative channelId owning `roomId` (supports Square sockets joining reserved battle rooms safely). */
  public roomChannelId: number | null = null;
  public slotIdx = -1;
  public prevRoomId = 0;
  public prevRoomKey = 0;

  /** Active square slot when inside CSquareStage. */
  public squareSlot = -1;

  /** Pending incoming couple proposals keyed by target character id (supports 1P & 2P independently). */
  public pendingProposals = new Map<number, PendingCoupleProposal>();

  /** Allowed room-invite keys ("chId:roomId:roomKey") for password bypass on C->S 76. */
  public invitedRooms = new Set<string>();

  /** Pending guild invite sent via C->S 354. */
  public pendingGuildInvite: PendingGuildInvite | null = null;

  /** Pending incoming Square PK challenges (keyed by challenger square slotIdx). */
  public pendingPkChallenges = new Set<number>();

  /** Comma-joined unclaimed gift IDs last pushed on C->S 288 -> S->C 204 so a subsequent C->S 288 runs QMark instead of starving it. */
  public lastDeliveredGiftSignature = "";
  /**
   * Optional observability hook invoked once per `send()` whose serialized payload exceeded
   * the S->C Mode-3 17-bit framing cap (MAX_RX_PACKET_LEN = 131,070 B). The packet is dropped
   * (never transmitted, session stays alive); the hook keeps the drop from being silent.
   * Wired up by `server.ts` to count `world.metrics.oversizedPacketsDropped` and warn-log.
   * Tests inject their own hook. The hook must not throw; a throwing hook is swallowed.
   */
  public onOversizedPacketDropped: ((serializedBytes: number) => void) | null = null;

  /** Client stage tracker for server-side routing hints. */
  public stage:
    | "handshake"
    | "login"
    | "select_server"
    | "lobby"
    | "prepare"
    | "game"
    | "shop"
    | "market"
    | "chatting"
    | "exchange"
    | "square" = "handshake";

  /** Last ping timestamp for diagnostics. */
  public lastPingAt: number = Date.now();

  /** Guard C->S 0 resource version sync to once per TCP connection (blocks repeated ~83 KB .ssd amplification). */
  public versionSynced = false;

  /** Tracks whether initial C->S 82 lobby bootstrap already ran on the current channel entry. */
  public channelInitSynced = false;

  constructor(
    service: ServiceKind,
    socket: Socket<SessionSocketData>,
    initialKey = 0,
    onClose?: (session: ClientSession) => void,
  ) {
    this.id = nextSessionId++;
    this.service = service;
    this.socket = socket;
    this.codec = new ServerFrameCodec(initialKey);
    this.remoteAddress = socket.remoteAddress;
    this.onClose = onClose;
  }

  public get primary(): AuthenticatedPlayer | undefined {
    return this.players[0];
  }

  public get isAuthenticated(): boolean {
    return this.players.length > 0;
  }

  /** Send the initial Mode 0 Connect packet and transition session key to newSessionKey. */
  public sendConnect(newSessionKey: number, serverMsg = ""): void {
    if (this.closed) return;
    const payload = buildConnectPayload({
      newSessionKey,
      isLoginServer: this.service === "login",
      serverMsg,
    });
    const frame = this.codec.encodeConnect(payload, newSessionKey);
    this.writeRaw(frame);
    this.stage = this.service === "login" ? "login" : this.stage;
  }

  /** Encode and send a Mode 3 S->C packet. */
  public send(writer: PacketWriter): void {
    if (this.closed) return;
    let frame: Uint8Array;
    try {
      frame = this.codec.encodeServerPacket(writer.toBytes());
    } catch {
      // Guard against oversized payloads (> MAX_RX_PACKET_LEN = 131,070 B) throwing out of broadcasts.
      // Never drop silently: notify the observability hook (best-effort; a throwing hook is swallowed).
      try {
        this.onOversizedPacketDropped?.(writer.length);
      } catch {
        // The hook itself failed — the packet is still dropped, and this must never take the session down.
      }
      return;
    }
    this.writeRaw(frame);
  }

  /** Send a Mode 3 S->C packet with empty body (opcode only). */
  public sendEmpty(opcode: number): void {
    this.send(PacketWriter.withOpcode(opcode, 3, 8));
  }

  /** Number of bytes currently queued waiting for socket drain (diagnostics/tests). */
  public get queuedTxBytes(): number {
    return this.pendingBytes;
  }

  /** Number of queued/in-flight FIFO packet dispatches (diagnostics/tests). */
  public get queuedDispatchDepth(): number {
    return this.dispatchDepth;
  }

  /**
   * Queue a packet handler strictly FIFO per session so back-to-back TCP packets
   * never overtake an async handler (e.g. Argon2id password verification on C->S 2 / 4 / 31 / 35).
   * Disconnects stalled/flooding peers exceeding MAX_DISPATCH_QUEUE_DEPTH.
   */
  public enqueueDispatch(fn: () => Promise<void> | void, onError: (err: unknown) => void): boolean {
    if (this.closed) return false;
    if (this.dispatchDepth >= MAX_DISPATCH_QUEUE_DEPTH) {
      this.close();
      return false;
    }
    this.dispatchDepth++;
    const run = async () => {
      if (this.closed) return;
      try {
        await fn();
      } catch (err) {
        try {
          onError(err);
        } catch {
          // The error reporter itself threw. The original handler error has already been routed
          // to onError once; swallow this secondary failure so the FIFO chain can never be poisoned
          // (a rejected chain link used to silently swallow every later packet on this session).
        }
      }
    };
    // `.then(run, run)` keeps the FIFO queue moving even if a previous link rejected for
    // any reason; the trailing `.catch` guarantees `next` never rejects so the chain cannot
    // strand the session without handler processing.
    const chained = this.dispatchChain ? this.dispatchChain.then(run, run) : run();
    const next = chained
      .finally(() => {
        this.dispatchDepth = Math.max(0, this.dispatchDepth - 1);
        if (this.dispatchChain === next) this.dispatchChain = null;
      })
      .catch(() => undefined);
    this.dispatchChain = next;
    return true;
  }

  /** Flush queued partial-write chunks when Bun invokes the socket `drain` callback. */
  public flushPending(): void {
    if (this.closed) {
      this.clearTxQueue();
      return;
    }
    while (this.pendingHead < this.pendingWrites.length) {
      const head = this.pendingWrites[this.pendingHead]!;
      let written = 0;
      try {
        written = this.socket.write(head);
      } catch {
        this.close();
        return;
      }
      if (written < 0) {
        this.close();
        return;
      }
      if (written === 0) break;
      if (written < head.length) {
        this.pendingWrites[this.pendingHead] = head.subarray(written);
        this.pendingBytes -= written;
        break;
      }
      this.pendingHead++;
      this.pendingBytes -= head.length;
    }
    if (this.pendingHead >= this.pendingWrites.length) {
      this.pendingWrites = [];
      this.pendingHead = 0;
      this.pendingBytes = 0;
    } else if (this.pendingHead >= 64 && this.pendingHead * 2 >= this.pendingWrites.length) {
      this.pendingWrites = this.pendingWrites.slice(this.pendingHead);
      this.pendingHead = 0;
    }
  }

  private writeRaw(data: Uint8Array): void {
    if (this.closed || data.length === 0) return;
    if (this.pendingHead < this.pendingWrites.length) {
      this.enqueueTx(data);
      return;
    }
    try {
      const written = this.socket.write(data);
      if (written < 0) {
        this.close();
        return;
      }
      if (written < data.length) {
        this.enqueueTx(written > 0 ? data.subarray(written) : data);
      }
    } catch {
      this.close();
    }
  }

  private enqueueTx(rem: Uint8Array): void {
    if (this.pendingBytes + rem.length > MAX_PENDING_TX_BYTES) {
      this.close();
      return;
    }
    this.pendingWrites.push(rem);
    this.pendingBytes += rem.length;
  }

  /** Drop any buffered outbound chunks (called on close and disconnect cleanup). */
  public clearTxQueue(): void {
    this.pendingWrites = [];
    this.pendingHead = 0;
    this.pendingBytes = 0;
  }

  public close(): void {
    if (this.closed) return;
    this.closed = true;
    this.clearTxQueue();
    try {
      this.socket.end();
    } catch {
      // ignore socket close races
    }
    this.onClose?.(this);
  }
}
