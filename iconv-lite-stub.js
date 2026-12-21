// Minimal iconv-lite replacement for Cloudflare Workers (UTF-8 only).
// Express/body-parser only needs these functions for JSON bodies.
export function encodingExists(enc) {
  return /^utf-?8$/i.test(String(enc || ''));
}
export function decode(buf, enc) {
  if (!encodingExists(enc)) throw new Error(`Unsupported encoding: ${enc}`);
  return new TextDecoder('utf-8').decode(buf);
}
export function encode(str, enc) {
  if (!encodingExists(enc)) throw new Error(`Unsupported encoding: ${enc}`);
  return Buffer.from(new TextEncoder().encode(String(str)));
}
export function getDecoder(enc) {
  if (!encodingExists(enc)) throw new Error(`Unsupported encoding: ${enc}`);
  const decoder = new TextDecoder('utf-8');
  return { write: (buf) => decoder.decode(buf, { stream: true }), end: () => decoder.decode() };
}
export function getEncoder(enc) {
  if (!encodingExists(enc)) throw new Error(`Unsupported encoding: ${enc}`);
  const encoder = new TextEncoder();
  return { write: (str) => Buffer.from(encoder.encode(String(str))), end: () => Buffer.alloc(0) };
}
export default { encodingExists, decode, encode, getDecoder, getEncoder };
