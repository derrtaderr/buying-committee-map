// Keys never reach a screen, a file or an error.
export function scrubber(keys) {
  const list = keys.filter((k) => typeof k === 'string' && k.trim().length > 3).flatMap((k) => [k, k.trim(), encodeURIComponent(k.trim())]);
  return (s) => list.reduce((t, k) => t.split(k).join('[key]'), String(s ?? ''));
}
/** An error for the user to read: scrubbed, and with no `cause`, because printing one prints everything in it. */
export class PlainError extends Error {
  constructor(message, more = {}) { super(message); this.name = 'PlainError'; Object.assign(this, more); }
}
