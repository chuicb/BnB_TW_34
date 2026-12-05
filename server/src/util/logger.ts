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

export function createLogger(opts: { format: LogFormat; verbose: boolean }): Logger {
  const emit = (level: LogLevel, event: string, fields?: Record<string, unknown>): void => {
    if (level === "debug" && !opts.verbose) return;
    if (opts.format === "json") {
      const payload = JSON.stringify({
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
            .map(([k, v]) => `${k}=${typeof v === "string" ? v : JSON.stringify(v)}`)
            .join(" ")
        : "";
    const line = `[${level.toUpperCase()}] ${event}${suffix}`;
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
