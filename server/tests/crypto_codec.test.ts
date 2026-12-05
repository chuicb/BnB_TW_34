import { describe, expect, test } from "bun:test";
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { decodeCp950, encodeCp950 } from "../src/codec/cp950.ts";
import { oleDateToUnixMs, PacketReader, PacketWriter, unixMsToOleDate } from "../src/codec/packet.ts";
import { decodeSsdFile, decodeSmartStream, encodeSmartStream, SmartStreamReader, SmartStreamWriter } from "../src/codec/smartStream.ts";
import { buildConnectPayload } from "../src/codec/structs.ts";
import { ENC_STR_KEY_PASS, ENC_STR_KEY_USER } from "../src/config.ts";
import { adler32, crc8, crc32 } from "../src/crypto/crc.ts";
import { ClientFrameCodec, ServerFrameCodec } from "../src/crypto/framing.ts";
import { S_DEC, S_ENC, sboxDec, sboxEnc } from "../src/crypto/sbox.ts";
import { xorCbcDecrypt, xorCbcEncrypt } from "../src/crypto/xorCbc.ts";
import { decodeMtUdpFrame, encodeMtUdpFrame, LOGIN_PROBE_REQUEST, LOGIN_PROBE_RESPONSE } from "../src/net/udp.ts";
import { buildMultiSvrSsd, parseMultiSvrSsd } from "../src/tools/makeMultisvr.ts";

function toHex(bytes: Uint8Array): string {
  return [...bytes].map((b) => b.toString(16).padStart(2, "0")).join(" ");
}

function fromHex(hex: string): Uint8Array {
  const parts = hex.trim().split(/\s+/);
  return new Uint8Array(parts.map((p) => Number.parseInt(p, 16)));
}

const REPO_ROOT = join(import.meta.dir, "..", "..");

describe("S-Box tables (CA.exe 0x008CE480 / 0x008CF480)", () => {
  test("exact lengths and SHA-256 digests", () => {
    expect(S_ENC.length).toBe(4096);
    expect(S_DEC.length).toBe(4096);
    const encHash = createHash("sha256").update(S_ENC).digest("hex");
    const decHash = createHash("sha256").update(S_DEC).digest("hex");
    expect(encHash).toBe("6eee0700c7096c57a992b1cf787e06d2b661cfb0fd8871c481e089c3a55fabfe");
    expect(decHash).toBe("89a66b67ca44457bc782c85cffff41abb45930c723983fd03bd9f2bc20b331d7");
  });

  test("all 16 tables are exact inverse bijections", () => {
    for (let key = 0; key < 16; key++) {
      for (let v = 0; v < 256; v++) {
        expect(sboxDec(key, sboxEnc(key, v))).toBe(v);
        expect(sboxEnc(key, sboxDec(key, v))).toBe(v);
      }
    }
  });
});

describe("Checksums (TV6, TV7, Adler-32)", () => {
  test("TV6: MSB-first CRC-32 (0x04C11DB7)", () => {
    const data = new TextEncoder().encode("123456789");
    expect(crc32(40, data)).toBe(0x38a36b66);
    expect(crc32(0, data)).toBe(0x89a1897f);
  });

  test("TV7: MSB-first CRC-8 (0x07) & MTUDPBase login probe", () => {
    expect(crc8(0, new Uint8Array([0x03, 0x00, 0x00]))).toBe(0xbd);
    expect(crc8(0, new Uint8Array([0x03, 0x00, 0x00, 0xbd]))).toBe(0x00);
    expect(crc8(0, new Uint8Array([0x03, 0x00, 0x05]))).toBe(0xa6);
    expect(crc8(0, new Uint8Array([0x03, 0x00, 0x02]))).toBe(0xb3);

    const req = encodeMtUdpFrame(new Uint8Array([0x00, 0x05]));
    const res = encodeMtUdpFrame(new Uint8Array([0x00, 0x02]));
    expect(toHex(req)).toBe(toHex(LOGIN_PROBE_REQUEST));
    expect(toHex(res)).toBe(toHex(LOGIN_PROBE_RESPONSE));
    expect(toHex(decodeMtUdpFrame(req)!)).toBe("00 05");
    expect(toHex(decodeMtUdpFrame(res)!)).toBe("00 02");

    // Corrupted byte fails CRC8 check
    const bad = req.slice();
    bad[2] = (bad[2] ?? 0) ^ 0x01;
    expect(decodeMtUdpFrame(bad)).toBeNull();
  });
});

describe("Wire Test Vectors (TV1..TV5)", () => {
  test("TV1: S->C Connect packet (Mode 0, initKey=0, seq=40, newKey=5, ver=34)", () => {
    const server = new ServerFrameCodec(0);
    const payload = buildConnectPayload({
      newSessionKey: 5,
      isLoginServer: true,
      serverMsg: "",
      url: "",
      dynImgVer: 0,
      patchFlag: false,
      ver1: 0,
      ver2: 34,
    });
    const wire = server.encodeConnect(payload, 5);
    expect(wire.length).toBe(23);
    expect(toHex(wire)).toBe(
      "69 00 14 00 00 00 00 22 00 00 00 05 00 00 01 00 00 00 00 00 00 00 00",
    );

    // Client decodes TV1 byte-for-byte
    const client = new ClientFrameCodec();
    const frames = client.pushServerBytes(wire);
    expect(frames.length).toBe(1);
    expect(frames[0]!.isConnect).toBe(true);
    const r = new PacketReader(frames[0]!.payload, 0);
    expect(r.u8()).toBe(0);
    expect(r.i16()).toBe(0);
    expect(r.i16()).toBe(34);
    expect(r.u32()).toBe(5);
    expect(r.str()).toBe("");
    expect(r.u8()).toBe(1);
  });

  test("TV2: C->S opcode 0 (Mode 2, sendSeq=40, key=5, 4x u32(0))", () => {
    const w = PacketWriter.withOpcode(0, 2);
    w.u32(0);
    w.u32(0);
    w.u32(0);
    w.u32(0);
    const plain = w.toBytes();
    expect(plain.length).toBe(18);
    expect(toHex(plain)).toBe(
      "a5 69 96 ca 53 95 96 ca 53 95 96 ca 53 95 96 ca 53 95",
    );

    const client = new ClientFrameCodec();
    // Receive TV1 first to establish sessionKey=5 WITHOUT resetting sendSeq (stays 40!)
    const server = new ServerFrameCodec(0);
    const connectWire = server.encodeConnect(
      buildConnectPayload({ newSessionKey: 5, isLoginServer: true }),
      5,
    );
    client.pushServerBytes(connectWire);
    client.setSessionKey(5);

    const wire = client.encodeClientPacket(plain);
    expect(wire.length).toBe(23);
    expect(toHex(wire)).toBe(
      "04 00 a5 7b 11 74 a3 99 27 8c 6a ef ee c3 9f 8b 0b 17 d5 27 00 00 ed",
    );

    // Server decodes TV2
    const decoded = server.pushClientBytes(wire);
    expect(decoded.length).toBe(1);
    expect(toHex(decoded[0]!)).toBe(toHex(plain));
  });

  test("TV3: S->C opcode 192 after Connect (Mode 3, seq=43, key=5, u8(0))", () => {
    const server = new ServerFrameCodec(0);
    server.encodeConnect(buildConnectPayload({ newSessionKey: 5, isLoginServer: true }), 5);

    const w = PacketWriter.withOpcode(192, 3);
    w.u8(0);
    const plain = w.toBytes();
    expect(toHex(plain)).toBe("a5 a9 5a");

    const wire = server.encodeServerPacket(plain);
    expect(wire.length).toBe(10);
    expect(toHex(wire)).toBe("7d 00 96 ca 53 96 12 b4 6f 03");

    // Client decodes TV3 via 1-byte-at-a-time drip feeding
    const client = new ClientFrameCodec();
    client.pushServerBytes(
      fromHex("69 00 14 00 00 00 00 22 00 00 00 05 00 00 01 00 00 00 00 00 00 00 00"),
    );
    client.setSessionKey(5);

    const got = [];
    for (let i = 0; i < wire.length; i++) {
      got.push(...client.pushServerBytes(wire.subarray(i, i + 1)));
    }
    expect(got.length).toBe(1);
    expect(toHex(got[0]!.payload)).toBe("a5 a9 5a");
  });

  test("TV4: WriteString('ABCDE') in Mode 1..3", () => {
    const w = new PacketWriter(2);
    w.str("ABCDE");
    expect(toHex(w.toBytes())).toBe("a5 6c d2 89 11 d4 1f");
    const r = new PacketReader(w.toBytes(), 2);
    expect(r.str()).toBe("ABCDE");
  });

  test("TV5: WriteEncString('test', 0x11223344) in Mode 1..3", () => {
    const w = new PacketWriter(2);
    w.encStr("test", ENC_STR_KEY_USER);
    expect(toHex(w.toBytes())).toBe("a5 6d ac 4b 64 36");
    const r = new PacketReader(w.toBytes(), 2);
    expect(r.encStr(ENC_STR_KEY_USER)).toBe("test");
  });

  test("XOR-CBC round-trip across arbitrary lengths 0..64", () => {
    for (let len = 0; len <= 64; len++) {
      const src = new Uint8Array(len);
      for (let i = 0; i < len; i++) src[i] = (i * 37 + 13) & 0xff;
      const enc = xorCbcEncrypt(src, ENC_STR_KEY_PASS);
      const dec = xorCbcDecrypt(enc, ENC_STR_KEY_PASS);
      expect(toHex(dec)).toBe(toHex(src));
    }
  });
});

describe("Packet codec types (u64 mask, CP950, OLE DATE, SYSTEMTIME)", () => {
  test("u64 XOR mask 0x0000000071B18589n (high 32 bits unchanged, low 32 bits XORed)", () => {
    const w = new PacketWriter(3);
    const val = 0x123456789abcdef0n;
    w.u64(val);
    const bytes = w.toBytes();
    const dv = new DataView(bytes.buffer, bytes.byteOffset, 8);
    expect(dv.getUint32(0, false)).toBe(0x12345678);
    expect(dv.getUint32(4, false)).toBe((0x9abcdef0 ^ 0x71b18589) >>> 0);
    const r = new PacketReader(bytes, 3);
    expect(r.u64()).toBe(val);
  });

  test("CP950 / Big5 Traditional Chinese strings", () => {
    const samples = ["爆爆王", "村莊 10", "繁體中文測試123", "藍寶 & 睏寶", ""];
    for (const s of samples) {
      expect(decodeCp950(encodeCp950(s))).toBe(s);
      const w = new PacketWriter(3);
      w.str(s);
      expect(new PacketReader(w.toBytes(), 3).str()).toBe(s);
    }
  });

  test("OLE Automation DATE float64 round-trip", () => {
    expect(unixMsToOleDate(0)).toBe(0);
    expect(oleDateToUnixMs(0)).toBe(0);
    const ms = Date.UTC(2026, 11, 5, 12, 30, 0);
    const w = new PacketWriter(3);
    w.oleDate(ms);
    const outMs = new PacketReader(w.toBytes(), 3).oleDate();
    expect(Math.abs(outMs - ms)).toBeLessThan(1000);
  });

  test("Windows SYSTEMTIME (16 B) round-trip", () => {
    const d = new Date(Date.UTC(2026, 11, 5, 8, 15, 30, 250));
    const w = new PacketWriter(3);
    w.systemTime(d);
    const st = new PacketReader(w.toBytes(), 3).systemTime();
    expect([...st]).toEqual([2026, 12, d.getUTCDay(), 5, 8, 15, 30, 250]);
  });
});

describe("SmartStream & real repository .ssd files", () => {
  test("decode all 4 original .ssd files without modifying them", () => {
    const multi = new Uint8Array(readFileSync(join(REPO_ROOT, "multisvr.ssd")));
    const dMulti = decodeSsdFile(multi);
    expect(multi.length).toBe(74);
    expect(dMulti.raw.length).toBe(116);
    expect(dMulti.fileAdler32).toBe(0xcf451835);
    expect(adler32(dMulti.encoded, 0)).toBe(0xcf451835);

    const entries = parseMultiSvrSsd(multi);
    expect(entries.length).toBe(16);
    expect(entries[0]).toEqual({ host: "210.208.92.71", port: 3838, groupIdx: 0 });
    expect(entries[1]).toEqual({ host: "210.208.92.72", port: 3838, groupIdx: 0 });
    expect(entries[8]).toEqual({ host: "210.208.92.71", port: 3848, groupIdx: 0 });

    const csys = decodeSsdFile(new Uint8Array(readFileSync(join(REPO_ROOT, "csysstr.ssd"))));
    expect(csys.raw.length).toBe(226599);

    const filt = decodeSsdFile(new Uint8Array(readFileSync(join(REPO_ROOT, "filterstr.ssd"))));
    expect(filt.raw.length).toBe(410);

    const fxd = decodeSsdFile(new Uint8Array(readFileSync(join(REPO_ROOT, "fxdynimginfo.ssd"))));
    expect(fxd.raw.length).toBe(281);
  });

  test("buildMultiSvrSsd round-trip and SmartStream streamHash", () => {
    const localSsd = buildMultiSvrSsd([
      { host: "127.0.0.1", port: 3838, groupIdx: 0 },
      { host: "192.168.1.10", port: 3848, groupIdx: 1 },
    ]);
    const parsed = parseMultiSvrSsd(localSsd);
    expect(parsed).toEqual([
      { host: "127.0.0.1", port: 3838, groupIdx: 0 },
      { host: "192.168.1.10", port: 3848, groupIdx: 1 },
    ]);

    const sw = new SmartStreamWriter();
    sw.u16(2);
    sw.str("自由頻道 1");
    sw.u32(0xdeadbeef);
    const enc = sw.finish(true);
    const dec = decodeSmartStream(enc.encoded);
    expect(dec.streamHash).toBe(enc.streamHash);
    expect(dec.streamHash).toBe(adler32(enc.encoded.subarray(5), 0));
    const sr = new SmartStreamReader(dec.raw);
    expect(sr.u16()).toBe(2);
    expect(sr.str()).toBe("自由頻道 1");
    expect(sr.u32()).toBe(0xdeadbeef);

    // Uncompressed path
    const rawEnc = encodeSmartStream(new Uint8Array([1, 2, 3]), false);
    expect(rawEnc.compressed).toBe(false);
    expect(toHex(decodeSmartStream(rawEnc.encoded).raw)).toBe("01 02 03");
  });
});
