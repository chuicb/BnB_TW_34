/**
 * TCP framing & CPacketSocket lead-byte state machine matching CA.exe TW v34
 * (CClientSocket / CPacketSocket 0x00724D10..0x00725580, sub_721230, sub_7217C0, sub_722370).
 *
 * Client parameters:
 *   client.recvBase = 102 (0x66)  -> Server SEND (S->C) base
 *   client.sendBase = 192 (0xC0)  -> Server RECV (C->S) base
 *   keySalt         = 231 (0xE7)
 *   initSeq         = 40  (0x28)
 *   seqStep         = 3
 *
 * Critical verified invariants:
 *   1. Initial Connect sessionKey MUST be in 0..15 (S-Box has no & 0xF mask in CA.exe).
 *   2. SetSessionKey updates sessionKey ONLY; it does NOT reset sendSeq / recvSeq.
 *   3. wire[1] pad byte in general frames is uninitialized memory in CA.exe; ignore on receive.
 *   4. CRC-8 / CRC-32 is computed over the DECRYPTED plaintext payload P with seed = seq.
 */

import { crc8, crc32 } from "./crc.ts";
import { sboxDec, sboxEnc } from "./sbox.ts";
import { xorCbcDecrypt, xorCbcEncrypt } from "./xorCbc.ts";

export type PacketMode = 0 | 1 | 2 | 3;

export const SC_LEAD_BASE = 102; // 0x66 (client recvBase)
export const CS_LEAD_BASE = 192; // 0xC0 (client sendBase)
export const LEAD_KEY_SALT = 231; // 0xE7
export const INITIAL_SEQ = 40; // 0x28
export const SEQ_STEP = 3;

export const LEN_MASK_16 = 0xa569;
export const LEN_MASK_32 = 0x96ca5395;
export const MAX_RX_PACKET_LEN = 0x1fffe; // 131,070 bytes (CA.exe RX cap)
export const MAX_RX_BUFFER_BYTES = 262_144; // 256 KiB per-socket RX cap against unbounded buffering

export function computeLeadByte(base: number, seq: number, sessionKey: number): number {
  return (((sessionKey + LEAD_KEY_SALT) & 0xff) ^ ((base + seq) & 0xff)) & 0xff;
}

export function deriveInitialKeyFromLead(leadByte: number, base = SC_LEAD_BASE, seq = INITIAL_SEQ): number {
  return (((leadByte ^ ((base + seq) & 0xff)) - LEAD_KEY_SALT) & 0xff);
}

/**
 * Encode the initial S->C Mode 0 Connect frame (3 + L bytes, 1-byte [lead] prefix).
 * Matches CReceivedPacketConnect (sub_722370).
 */
export function encodeConnectFrame(payload: Uint8Array, initKey: number, scSeq = INITIAL_SEQ): Uint8Array {
  if (!Number.isInteger(initKey) || initKey < 0 || initKey > 15) {
    throw new RangeError(`Initial Connect key must be in 0..15 (got ${initKey})`);
  }
  const len = payload.length;
  if (len < 1 || len > 0xffff) {
    throw new RangeError(`Invalid Connect payload length: ${len}`);
  }
  const out = new Uint8Array(3 + len);
  out[0] = computeLeadByte(SC_LEAD_BASE, scSeq, initKey);
  out[1] = (len >>> 8) & 0xff;
  out[2] = len & 0xff;
  out.set(payload, 3);
  if (scSeq !== 0) {
    out[3] = sboxEnc(initKey, payload[0]!);
  }
  return out;
}

export class FramingError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "FramingError";
  }
}

/**
 * Decode the initial S->C Mode 0 Connect frame (used by client test simulator).
 * Returns null if more bytes are needed.
 */
export function tryDecodeConnectFrame(
  buf: Uint8Array,
  scSeq = INITIAL_SEQ,
): { payload: Uint8Array; initKey: number; consumed: number } | null {
  if (buf.length < 3) return null;
  const len = (buf[1]! << 8) | buf[2]!;
  if (len < 1) {
    throw new FramingError(`Invalid S->C Connect payload length: ${len}`);
  }
  const initKey = deriveInitialKeyFromLead(buf[0]!, SC_LEAD_BASE, scSeq);
  // NOTE: CA.exe actually reads the real 32-bit session key from the decoded payload later, but we use the low 4 bits from the lead byte just to decode the first byte in mode 3.
  if (initKey > 15) {
    throw new FramingError(`Invalid S->C Connect initial key: ${initKey} (expected 0..15)`);
  }
  if (buf.length < 3 + len) return null;
  const payload = buf.slice(3, 3 + len);
  if (scSeq !== 0) {
    payload[0] = sboxDec(initKey, payload[0]!);
  }
  return { payload, initKey, consumed: 3 + len };
}

/**
 * Encode a general packet frame (Mode 1, 2, or 3) with 2-byte [lead, pad=0] prefix.
 */
export function encodeGeneralFrame(
  payload: Uint8Array,
  mode: 1 | 2 | 3,
  base: number,
  seq: number,
  sessionKey: number,
  padByte = 0,
): Uint8Array {
  const len = payload.length;
  const encrypted = xorCbcEncrypt(payload, seq);
  const lead = computeLeadByte(base, seq, sessionKey);

  if (mode === 3) {
    const out = new Uint8Array(7 + len);
    out[0] = lead;
    out[1] = padByte & 0xff;
    const maskedLen = (len ^ LEN_MASK_32) >>> 0;
    const dv = new DataView(out.buffer);
    dv.setUint32(2, maskedLen, false);
    out.set(encrypted, 6);
    out[6 + len] = crc8(seq & 0xff, payload);
    return out;
  }

  if (mode === 2) {
    if (len > 0xffff) throw new RangeError(`Mode 2 payload exceeds 65535 bytes: ${len}`);
    const out = new Uint8Array(5 + len);
    out[0] = lead;
    out[1] = padByte & 0xff;
    const maskedLen = (len ^ LEN_MASK_16) & 0xffff;
    out[2] = (maskedLen >>> 8) & 0xff;
    out[3] = maskedLen & 0xff;
    out.set(encrypted, 4);
    out[4 + len] = crc8(seq & 0xff, payload);
    return out;
  }

  // Mode 1 (reserved, CRC-32)
  if (len > 0xffff) throw new RangeError(`Mode 1 payload exceeds 65535 bytes: ${len}`);
  const out = new Uint8Array(8 + len);
  out[0] = lead;
  out[1] = padByte & 0xff;
  const maskedLen = (len ^ LEN_MASK_16) & 0xffff;
  out[2] = (maskedLen >>> 8) & 0xff;
  out[3] = maskedLen & 0xff;
  out.set(encrypted, 4);
  const dv = new DataView(out.buffer);
  dv.setUint32(4 + len, crc32(seq, payload), false);
  return out;
}

/**
 * Per-connection server-side framing state (sends S->C Mode 0 Connect then Mode 3; receives C->S Mode 2).
 */
export class ServerFrameCodec {
  public sessionKey: number;
  public scSeq: number = INITIAL_SEQ;
  public csSeq: number = INITIAL_SEQ;
  private rxBuf: Uint8Array = new Uint8Array(0);
  private connectSent = false;

  constructor(initialKey = 0) {
    if (!Number.isInteger(initialKey) || initialKey < 0 || initialKey > 15) {
      throw new RangeError(`initialKey must be in 0..15 (got ${initialKey})`);
    }
    this.sessionKey = initialKey;
  }

  /**
   * Build the initial S->C Mode 0 Connect frame, advance scSeq by +3, and update sessionKey
   * to newSessionKey WITHOUT resetting scSeq or csSeq.
   */
  public encodeConnect(payload: Uint8Array, newSessionKey: number): Uint8Array {
    if (this.connectSent) {
      throw new Error("Connect frame was already encoded for this session");
    }
    const frame = encodeConnectFrame(payload, this.sessionKey, this.scSeq);
    this.scSeq = (this.scSeq + SEQ_STEP) >>> 0;
    this.sessionKey = newSessionKey >>> 0;
    this.connectSent = true;
    return frame;
  }

  /** Encode an S->C Mode 3 packet frame and advance scSeq by +3. */
  public encodeServerPacket(payload: Uint8Array): Uint8Array {
    if (payload.length > MAX_RX_PACKET_LEN) {
      throw new FramingError(
        `S->C Mode 3 payload exceeds 17-bit framing cap (${payload.length} > ${MAX_RX_PACKET_LEN})`,
      );
    }
    const frame = encodeGeneralFrame(payload, 3, SC_LEAD_BASE, this.scSeq, this.sessionKey);
    this.scSeq = (this.scSeq + SEQ_STEP) >>> 0;
    return frame;
  }

  /** Append raw TCP bytes and extract all complete decrypted C->S Mode 2 plaintext payloads. */
  public pushClientBytes(chunk: Uint8Array): Uint8Array[] {
    if (chunk.length === 0) return [];
    const pendingLen = this.rxBuf.length + chunk.length;
    if (pendingLen > MAX_RX_BUFFER_BYTES) {
      this.rxBuf = new Uint8Array(0);
      throw new FramingError(
        `C->S RX buffer limit exceeded (${pendingLen} > ${MAX_RX_BUFFER_BYTES})`,
      );
    }
    if (this.rxBuf.length === 0) {
      this.rxBuf = new Uint8Array(chunk);
    } else {
      const merged = new Uint8Array(this.rxBuf.length + chunk.length);
      merged.set(this.rxBuf, 0);
      merged.set(chunk, this.rxBuf.length);
      this.rxBuf = merged;
    }

    const packets: Uint8Array[] = [];
    let offset = 0;

    while (this.rxBuf.length - offset >= 5) {
      const lead = this.rxBuf[offset]!;
      const expectedLead = computeLeadByte(CS_LEAD_BASE, this.csSeq, this.sessionKey);
      if (lead !== expectedLead) {
        this.rxBuf = new Uint8Array(0);
        throw new FramingError(
          `Invalid C->S lead byte: got 0x${lead.toString(16).padStart(2, "0")}, expected 0x${expectedLead.toString(16).padStart(2, "0")} (seq=${this.csSeq}, key=${this.sessionKey})`,
        );
      }
      // NOTE: rxBuf[offset + 1] is intentionally ignored (uninitialized memory in CA.exe).
      const maskedLen = (this.rxBuf[offset + 2]! << 8) | this.rxBuf[offset + 3]!;
      const len = (maskedLen ^ LEN_MASK_16) & 0xffff;
      if (len < 2) {
        this.rxBuf = new Uint8Array(0);
        throw new FramingError(`Invalid C->S Mode 2 payload length: ${len}`);
      }
      const total = 5 + len;
      if (this.rxBuf.length - offset < total) break;

      const cipher = this.rxBuf.subarray(offset + 4, offset + 4 + len);
      const wireCrc = this.rxBuf[offset + 4 + len]!;
      const plain = xorCbcDecrypt(cipher, this.csSeq);
      const calcCrc = crc8(this.csSeq & 0xff, plain);
      if (wireCrc !== calcCrc) {
        this.rxBuf = new Uint8Array(0);
        throw new FramingError(
          `C->S CRC-8 mismatch: wire=0x${wireCrc.toString(16).padStart(2, "0")}, calc=0x${calcCrc.toString(16).padStart(2, "0")} (seq=${this.csSeq})`,
        );
      }

      this.csSeq = (this.csSeq + SEQ_STEP) >>> 0;
      offset += total;
      packets.push(plain);
    }

    if (offset > 0) {
      this.rxBuf = offset === this.rxBuf.length ? new Uint8Array(0) : this.rxBuf.slice(offset);
    }
    return packets;
  }
}

/**
 * Mirror client-side codec (receives S->C Mode 0 Connect then Mode 3; sends C->S Mode 2).
 * Used in unit & end-to-end integration tests simulating CA.exe.
 */
export class ClientFrameCodec {
  public sessionKey = 0;
  public hasKey = false;
  public recvSeq: number = INITIAL_SEQ;
  public sendSeq: number = INITIAL_SEQ;
  private rxBuf: Uint8Array = new Uint8Array(0);
  private mode: PacketMode = 0;

  public setSessionKey(newKey: number): void {
    this.sessionKey = newKey >>> 0;
    this.hasKey = true;
    this.mode = 3;
  }

  public encodeClientPacket(payload: Uint8Array, padByte = 0): Uint8Array {
    const frame = encodeGeneralFrame(payload, 2, CS_LEAD_BASE, this.sendSeq, this.sessionKey, padByte);
    this.sendSeq = (this.sendSeq + SEQ_STEP) >>> 0;
    return frame;
  }

  public pushServerBytes(chunk: Uint8Array): Array<{ isConnect: boolean; payload: Uint8Array }> {
    const maxClientRxBuf = MAX_RX_BUFFER_BYTES * 2;
    if (chunk.length > 0) {
      const pendingLen = this.rxBuf.length + chunk.length;
      if (pendingLen > maxClientRxBuf) {
        this.rxBuf = new Uint8Array(0);
        throw new FramingError(
          `S->C RX buffer limit exceeded (${pendingLen} > ${maxClientRxBuf})`,
        );
      }
      const merged = new Uint8Array(pendingLen);
      merged.set(this.rxBuf, 0);
      merged.set(chunk, this.rxBuf.length);
      this.rxBuf = merged;
    }

    const out: Array<{ isConnect: boolean; payload: Uint8Array }> = [];
    while (true) {
      if (!this.hasKey && this.mode === 0) {
        let res: { payload: Uint8Array; initKey: number; consumed: number } | null;
        try {
          res = tryDecodeConnectFrame(this.rxBuf, this.recvSeq);
        } catch (err) {
          this.rxBuf = new Uint8Array(0);
          throw err;
        }
        if (!res) break;
        this.sessionKey = res.initKey;
        this.hasKey = true;
        this.recvSeq = (this.recvSeq + SEQ_STEP) >>> 0;
        this.rxBuf = this.rxBuf.slice(res.consumed);
        out.push({ isConnect: true, payload: res.payload });
        // Caller must call setSessionKey(newKey) before decoding subsequent Mode 3 packets,
        // so return immediately after Connect!
        break;
      }

      if (this.rxBuf.length < 7) break;
      const lead = this.rxBuf[0]!;
      const expectedLead = computeLeadByte(SC_LEAD_BASE, this.recvSeq, this.sessionKey);
      if (lead !== expectedLead) {
        this.rxBuf = new Uint8Array(0);
        throw new FramingError(
          `Invalid S->C lead byte: got 0x${lead.toString(16)}, expected 0x${expectedLead.toString(16)} (seq=${this.recvSeq}, key=${this.sessionKey})`,
        );
      }
      const dv = new DataView(this.rxBuf.buffer, this.rxBuf.byteOffset, this.rxBuf.byteLength);
      const len = (dv.getUint32(2, false) ^ LEN_MASK_32) >>> 0;
      if (len < 2 || len > MAX_RX_PACKET_LEN) {
        this.rxBuf = new Uint8Array(0);
        throw new FramingError(`Invalid S->C Mode 3 payload length: ${len}`);
      }
      const total = 7 + len;
      if (this.rxBuf.length < total) break;

      const cipher = this.rxBuf.subarray(6, 6 + len);
      const wireCrc = this.rxBuf[6 + len]!;
      const plain = xorCbcDecrypt(cipher, this.recvSeq);
      const calcCrc = crc8(this.recvSeq & 0xff, plain);
      if (wireCrc !== calcCrc) {
        this.rxBuf = new Uint8Array(0);
        throw new FramingError(`S->C CRC-8 mismatch: wire=0x${wireCrc.toString(16)}, calc=0x${calcCrc.toString(16)}`);
      }
      this.recvSeq = (this.recvSeq + SEQ_STEP) >>> 0;
      this.rxBuf = this.rxBuf.slice(total);
      out.push({ isConnect: false, payload: plain });
    }
    return out;
  }
}
