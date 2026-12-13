/**
 * Shared IP normalization and HTTP host formatting helpers.
 */

/**
 * Strip surrounding `[...]` brackets from IPv6 literals, then an IPv4-mapped IPv6 prefix
 * (`[::ffff:a.b.c.d]` / `::ffff:a.b.c.d` -> `a.b.c.d`, case-insensitive), and trim.
 * Brackets may appear depending on the socket API; normalizing both sides of an IP comparison
 * keeps TCP-vs-UDP binding checks consistent regardless of which API produced the string.
 */
const IPV4_MAPPED_HEX_RE = /^([0-9a-f]{1,4}):([0-9a-f]{1,4})$/;

export function normIp(ip: string): string {
  // IPs are case-insensitive; normalize everything (IPv6 hextet case, IPv4-mapped prefix) so TCP↔UDP
  // endpoint comparisons can never mismatch on casing or v4-mapped encoding alone.
  let trimmed = ip.trim().toLowerCase();
  if (trimmed.length >= 2 && trimmed.startsWith("[") && trimmed.endsWith("]")) {
    trimmed = trimmed.slice(1, -1);
  }
  if (trimmed.length > 7 && trimmed.startsWith("::ffff:")) {
    const rest = trimmed.slice(7);
    // Canonical dotted form "::ffff:a.b.c.d" — strip the prefix (RFC 5952 preferred text form).
    if (rest.includes(".")) return rest;
    // Hex-pair form "::ffff:hhhh:hhhh" (e.g. "::ffff:7f00:1") — what some socket APIs print for
    // IPv4-mapped connections. Expand to dotted-decimal so TCP↔UDP endpoint comparisons
    // (used by the UDP relay to bind src/dst to the active TCP session IP) can never mismatch.
    const m = IPV4_MAPPED_HEX_RE.exec(rest);
    if (m) {
      const hi = Number.parseInt(m[1]!, 16);
      const lo = Number.parseInt(m[2]!, 16);
      return `${(hi >> 8) & 0xff}.${hi & 0xff}.${(lo >> 8) & 0xff}.${lo & 0xff}`;
    }
    return rest;
  }
  return trimmed;
}

/** Wrap bare IPv6 literals in `[...]` for valid `http://host:port/...` URLs. */
export function formatUrlHost(host: string): string {
  const trimmed = host.trim();
  if (trimmed.includes(":") && !(trimmed.startsWith("[") && trimmed.endsWith("]"))) {
    return `[${trimmed}]`;
  }
  return trimmed;
}

/** Strip matching surrounding `[...]` brackets from an IPv6 literal for raw socket APIs. */
export function stripIpv6Brackets(host: string): string {
  const trimmed = host.trim();
  if (trimmed.startsWith("[") && trimmed.endsWith("]")) {
    return trimmed.slice(1, -1);
  }
  return trimmed;
}

/** True when `host` resolves syntactically to a local loopback address (`127.0.0.1`, `::1`, or `localhost`). */
export function isLoopbackHost(host: string): boolean {
  const n = normIp(stripIpv6Brackets(host)).toLowerCase();
  return n === "127.0.0.1" || n === "::1" || n === "localhost";
}

const IPV4_OCTET_RE = /^(?:0|[1-9]\d{0,2})$/;

/** Parse a strict dotted-decimal IPv4 literal (no leading zeros, 0..255 per octet). Throws on invalid input. */
export function parseIpv4Octets(ip: string): [number, number, number, number] {
  const raw = ip.split(".");
  if (raw.length !== 4 || raw.some((p) => !IPV4_OCTET_RE.test(p))) {
    throw new Error(`Invalid IPv4 address: ${ip}`);
  }
  const parts = raw.map((p) => Number(p));
  if (parts.some((n) => n < 0 || n > 255)) {
    throw new Error(`Invalid IPv4 address: ${ip}`);
  }
  return [parts[0]!, parts[1]!, parts[2]!, parts[3]!];
}

/** True when `ip` is a strict dotted-decimal IPv4 literal (no leading zeros, 0..255 per octet). */
export function isValidIpv4(ip: string): boolean {
  const raw = ip.split(".");
  if (raw.length !== 4) return false;
  for (let i = 0; i < 4; i++) {
    const part = raw[i]!;
    if (!IPV4_OCTET_RE.test(part)) return false;
    const n = Number(part);
    if (n < 0 || n > 255) return false;
  }
  return true;
}

/** IPv4 dotted-quad → 4 network-order bytes (same validation as {@link parseIpv4Octets}). */
export function ipv4ToNetBytes(ip: string): Uint8Array {
  return new Uint8Array(parseIpv4Octets(ip));
}
