/**
 * Lightweight structured logger supporting plain text ("text") and NDJSON ("json") formats.
 * Zero external runtime dependencies.
 */

export type LogFormat = "text" | "json";
export type LogLevel = "debug" | "info" | "warn" | "error";

export interface Logger {
  debug(event: string, fields?: Record<string, unknown>): void;
  info(event: string, fields?: Record<string, unknown>): void;
  warn(event: string, fields?: Record<string, unknown>): void;
  error(event: string, fields?: Record<string, unknown>): void;
}

function safeJsonStringify(value: unknown): string {
  const seen = new WeakSet<object>();
  try {
    return JSON.stringify(value, (_key, val: unknown) => {
      if (typeof val === "bigint") return val.toString();
      if (val instanceof Error) return { name: val.name, message: val.message };
      if (typeof val === "object" && val !== null) {
        if (seen.has(val)) return "[Circular]";
        seen.add(val);
      }
      return val;
    });
  } catch {
    return String(value);
  }
}

export function createLogger(opts: { format: LogFormat; verbose: boolean }): Logger {
  const emit = (level: LogLevel, event: string, fields?: Record<string, unknown>): void => {
    if (level === "debug" && !opts.verbose) return;
    if (opts.format === "json") {
      const payload = safeJsonStringify({
        ts: new Date().toISOString(),
        level,
        event,
        ...(fields ?? {}),
      });
      if (level === "error") console.error(payload);
      else if (level === "warn") console.warn(payload);
      else console.log(payload);
      return;
    }
    const suffix =
      fields && Object.keys(fields).length > 0
        ? " " +
          Object.entries(fields)
            .map(([k, v]) => {
              const formatted =
                typeof v === "string"
                  ? v.replace(/[\r\n]+/g, " ")
                  : typeof v === "bigint"
                    ? v.toString()
                    : safeJsonStringify(v);
              return `${k}=${formatted}`;
            })
            .join(" ")
        : "";
    const line = `[${level.toUpperCase()}] ${event.replace(/[\r\n]+/g, " ")}${suffix}`;
    if (level === "error") console.error(line);
    else if (level === "warn") console.warn(line);
    else console.log(line);
  };

  return {
    debug: (event, fields) => emit("debug", event, fields),
    info: (event, fields) => emit("info", event, fields),
    warn: (event, fields) => emit("warn", event, fields),
    error: (event, fields) => emit("error", event, fields),
  };
}
