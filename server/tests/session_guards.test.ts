/**
 * Phase 225: ClientSession defensive paths — head-of-line partial writes whose socket starts
 * throwing, close-during-flush, oversized mode-3 payloads dropped by the codec, and socket.end
 * races on close. Uses a stubbed Bun Socket (the class only relies on remoteAddress/write/end).
 */
import { describe, expect, test } from "bun:test";
import type { Socket } from "bun";
import { ClientSession, type SessionSocketData } from "../src/net/session.ts";
import { PacketWriter } from "../src/codec/packet.ts";

interface FakeSocket {
  remoteAddress: string;
  write: (data: Uint8Array) => number;
  end: () => void;
}

const mkSession = (
  fake: FakeSocket,
  onClose?: (session: ClientSession) => void,
): ClientSession =>
  new ClientSession("channel", fake as unknown as Socket<SessionSocketData>, 0, onClose);

describe("Phase 225: ClientSession defensive paths", () => {
  test("send drops an oversized Mode-3 payload instead of throwing out of broadcasts", () => {
    const calls: Uint8Array[] = [];
    const session = mkSession({
      remoteAddress: "127.0.0.1",
      write: (data) => {
        calls.push(data);
        return data.length;
      },
      end: () => undefined,
    });
    const w = PacketWriter.withOpcode(999, 3);
    w.raw(new Uint8Array(200_000)); // exceeds MAX_RX_PACKET_LEN (131,070)
    expect(() => session.send(w)).not.toThrow();
    expect(calls.length).toBe(0);
    expect(session.closed).toBe(false);
  });

  test("flushPending on a closed session clears the queue and returns silently", () => {
    const session = mkSession({
      remoteAddress: "127.0.0.1",
      write: (data) => data.length,
      end: () => undefined,
    });
    session.close();
    expect(session.closed).toBe(true);
    expect(() => session.flushPending()).not.toThrow();
    expect(session.queuedTxBytes).toBe(0);
  });

  test("flushPending closes the session when the socket starts throwing mid-queue", () => {
    let calls = 0;
    let mode: "partial" | "throw" = "partial";
    const fake: FakeSocket = {
      remoteAddress: "127.0.0.1",
      write: (data) => {
        calls++;
        if (mode === "throw") throw new Error("broken pipe");
        return Math.min(1, data.length); // partial write -> remainder queued
      },
      end: () => undefined,
    };
    const session = mkSession(fake);
    session.sendEmpty(888); // encodes, write() returns 1 byte -> remainder queued
    expect(session.queuedTxBytes).toBeGreaterThan(0);
    mode = "throw";
    expect(() => session.flushPending()).not.toThrow();
    expect(session.closed).toBe(true);
    expect(session.queuedTxBytes).toBe(0);
    expect(calls).toBeGreaterThanOrEqual(2);
  });

  test("close ignores a socket.end that throws (close race) and still fires onClose", () => {
    let onCloseCalled = false;
    const session = mkSession(
      {
        remoteAddress: "127.0.0.1",
        write: (data) => data.length,
        end: () => {
          throw new Error("already closed");
        },
      },
      () => {
        onCloseCalled = true;
      },
    );
    expect(() => session.close()).not.toThrow();
    expect(session.closed).toBe(true);
    expect(onCloseCalled).toBe(true);
  });
});
