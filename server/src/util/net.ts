/**
 * Shared IP normalization and HTTP host formatting helpers.
 */

/** Strip IPv4-mapped IPv6 prefix (`::ffff:a.b.c.d` -> `a.b.c.d`, case-insensitive) and trim. */
export function normIp(ip: string): string {
  const trimmed = ip.trim();
  if (trimmed.length > 7 && trimmed.slice(0, 7).toLowerCase() === "::ffff:") {
    return trimmed.slice(7);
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
  const n = stripIpv6Brackets(normIp(host)).toLowerCase();
  return n === "127.0.0.1" || n === "::1" || n === "localhost";
}
