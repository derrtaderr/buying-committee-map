/** The link if it is a plain web link, otherwise null. Everything in the file is untrusted. */
export function safeUrl(v) {
  if (typeof v !== 'string' || !/^https?:\/\//i.test(v)) return null;
  try { return new URL(v).href; } catch { return null; }
}
