// PBKDF2 password hashing using Web Crypto. Works in browser & Electron renderer.
function buf2hex(buf: ArrayBuffer): string {
  return Array.from(new Uint8Array(buf))
    .map((b) => b.toString(16).padStart(2, "0"))
    .join("");
}
function hex2buf(hex: string): Uint8Array {
  const out = new Uint8Array(hex.length / 2);
  for (let i = 0; i < out.length; i++) out[i] = parseInt(hex.substr(i * 2, 2), 16);
  return out;
}

const ITER = 120_000;
const KEYLEN = 32;

export async function hashPassword(password: string, saltHex?: string) {
  const saltBytes = saltHex ? hex2buf(saltHex) : crypto.getRandomValues(new Uint8Array(16));
  const saltBuf = new ArrayBuffer(saltBytes.length);
  new Uint8Array(saltBuf).set(saltBytes);
  const key = await crypto.subtle.importKey(
    "raw",
    new TextEncoder().encode(password),
    "PBKDF2",
    false,
    ["deriveBits"]
  );
  const bits = await crypto.subtle.deriveBits(
    { name: "PBKDF2", salt: saltBuf, iterations: ITER, hash: "SHA-256" },
    key,
    KEYLEN * 8
  );
  return { hash: buf2hex(bits), salt: buf2hex(saltBuf) };
}

export async function verifyPassword(password: string, hashHex: string, saltHex: string) {
  const { hash } = await hashPassword(password, saltHex);
  // constant-time-ish compare
  if (hash.length !== hashHex.length) return false;
  let diff = 0;
  for (let i = 0; i < hash.length; i++) diff |= hash.charCodeAt(i) ^ hashHex.charCodeAt(i);
  return diff === 0;
}
