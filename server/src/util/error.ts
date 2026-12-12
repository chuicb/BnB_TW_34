/**
 * Shared error-to-message conversion for log and diagnostic paths.
 *
 * Historically every call site spelled out `err instanceof Error ? err.message : String(err)`
 * inline (50+ copies); centralizing it keeps the exact same output while making the intent
 * ("log a human-readable message, never throw") readable at a glance. Non-Error throws
 * (strings, numbers, plain objects) fall back to `String(err)` — identical to the inline idiom.
 */
export function errorMessage(err: unknown): string {
  return err instanceof Error ? err.message : String(err);
}
