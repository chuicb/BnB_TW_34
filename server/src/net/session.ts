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
  items: Array<{ itemUid: number; itemId: number; expireDate: Date | null }>;
  locked: boolean;
  confirmed: boolean;
}

export interface SessionSocketData {
  session: ClientSession;
}

let nextSessionId = 1;

export class ClientSession {
  public readonly id: number;
  public readonly service: ServiceKind;
  public readonly socket: Socket<SessionSocketData>;
  public readonly codec: ServerFrameCodec;
  public readonly remoteAddress: string;
  public closed = false;

  /** Authenticated 1P (and optional 2P) players bound to this connection. */
  public players: AuthenticatedPlayer[] = [];

  /** Current channel assignment (when on channel/game/shop/square). */
  public channelId = 0;
  public channelType = 43;

  /** Active room / slot when inside CPrepareStage, CGameStage, CChattingStage, or CExchangeStage. */
  public roomId: number | null = null;
  public slotIdx = -1;
  public prevRoomId = 0;
  public prevRoomKey = 0;

  /** Active square slot when inside CSquareStage. */
  public squareSlot = -1;

  /** Pending incoming couple proposal. */
  public pendingProposal: {
    fromCharId: number;
    fromPlayerIdx: number;
    fromName: string;
    message: string;
    ringType: number;
  } | null = null;

  /** Pending incoming room/exchange invite. */
  public pendingInviteFrom: string | null = null;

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

  constructor(
    service: ServiceKind,
    socket: Socket<SessionSocketData>,
    initialKey = 0,
  ) {
    this.id = nextSessionId++;
    this.service = service;
    this.socket = socket;
    this.codec = new ServerFrameCodec(initialKey);
    this.remoteAddress = socket.remoteAddress;
  }

  public get primary(): AuthenticatedPlayer | undefined {
    return this.players[0];
  }

  public get isAuthenticated(): boolean {
    return this.players.length > 0;
  }

  /** Send the initial Mode 0 Connect packet and transition session key to newSessionKey. */
  public sendConnect(newSessionKey: number, serverMsg = ""): void {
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
    const frame = this.codec.encodeServerPacket(writer.toBytes());
    this.writeRaw(frame);
  }

  /** Send a Mode 3 S->C packet with empty body (opcode only). */
  public sendEmpty(opcode: number): void {
    this.send(PacketWriter.withOpcode(opcode, 3, 8));
  }

  private writeRaw(data: Uint8Array): void {
    if (this.closed) return;
    try {
      this.socket.write(data);
    } catch {
      this.closed = true;
    }
  }

  public close(): void {
    if (this.closed) return;
    this.closed = true;
    try {
      this.socket.end();
    } catch {
      // ignore socket close races
    }
  }
}
