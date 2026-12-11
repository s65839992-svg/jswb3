import { scryptSync } from "node:crypto";

const encoder = new TextEncoder();
const decoder = new TextDecoder();
const passwordCost = { N: 32768, r: 8, p: 3, maxmem: 48 * 1024 * 1024 };
const base32 = "ABCDEFGHIJKLMNOPQRSTUVWXYZ234567";

export function encode(bytes) {
  return btoa(String.fromCharCode(...new Uint8Array(bytes)))
    .replaceAll("+", "-").replaceAll("/", "_").replace(/=+$/, "");
}

export function decode(value) {
  return Uint8Array.from(atob(value.replaceAll("-", "+").replaceAll("_", "/")), char => char.charCodeAt(0));
}

export function randomToken(size = 32) {
  return encode(crypto.getRandomValues(new Uint8Array(size)));
}

export async function digest(value) {
  return encode(await crypto.subtle.digest("SHA-256", encoder.encode(value)));
}

export async function equal(left, right) {
  const key = await crypto.subtle.importKey("raw", crypto.getRandomValues(new Uint8Array(32)),
    { name: "HMAC", hash: "SHA-256" }, false, ["sign", "verify"]);
  const signature = await crypto.subtle.sign("HMAC", key, encoder.encode(left));
  return crypto.subtle.verify("HMAC", key, signature, encoder.encode(right));
}

export async function sign(secret, value) {
  const key = await crypto.subtle.importKey("raw", encoder.encode(secret),
    { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  return encode(await crypto.subtle.sign("HMAC", key, encoder.encode(value)));
}

export function numericCode() {
  const value = new Uint32Array(1);
  do crypto.getRandomValues(value); while (value[0] >= 4_294_000_000);
  return String(value[0] % 1_000_000).padStart(6, "0");
}

export function validPassword(value) {
  return typeof value === "string" && value.length >= 12 && value.length <= 128;
}

function derivePassword(value, salt) {
  return encode(scryptSync(value, salt, 32, passwordCost));
}

export async function hashPassword(value) {
  const salt = crypto.getRandomValues(new Uint8Array(16));
  return encode(salt) + "." + derivePassword(value, salt);
}

export async function verifyPassword(value, stored) {
  if (!validPassword(value)) return false;
  const [salt, expected] = (stored ?? "AAAAAAAAAAAAAAAAAAAAAA.").split(".");
  const computed = derivePassword(value, decode(salt));
  return Boolean(stored) && await equal(computed, expected);
}

export function newTotpSecret() {
  const bytes = crypto.getRandomValues(new Uint8Array(20));
  let bits = "";
  for (const byte of bytes) bits += byte.toString(2).padStart(8, "0");
  return bits.match(/.{5}/g).map(part => base32[Number.parseInt(part, 2)]).join("");
}

export async function totp(secret, step) {
  const bits = [...secret].map(char => base32.indexOf(char).toString(2).padStart(5, "0")).join("");
  const bytes = Uint8Array.from(bits.match(/.{8}/g), part => Number.parseInt(part, 2));
  const counter = new DataView(new ArrayBuffer(8));
  counter.setBigUint64(0, BigInt(step));
  const key = await crypto.subtle.importKey("raw", bytes, { name: "HMAC", hash: "SHA-1" }, false, ["sign"]);
  const signature = new DataView(await crypto.subtle.sign("HMAC", key, counter));
  const offset = signature.getUint8(signature.byteLength - 1) & 15;
  return String((signature.getUint32(offset) & 0x7fffffff) % 1_000_000).padStart(6, "0");
}

export async function totpStep(secret, code, now) {
  if (!/^\d{6}$/.test(code)) return null;
  const current = Math.floor(now / 30);
  for (const step of [current, current - 1, current + 1]) {
    if (await equal(await totp(secret, step), code)) return step;
  }
  return null;
}

async function encryptionKey(secret) {
  return crypto.subtle.importKey("raw", decode(secret), "AES-GCM", false, ["encrypt", "decrypt"]);
}

export async function encryptTotp(key, secret, username) {
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const ciphertext = await crypto.subtle.encrypt(
    { name: "AES-GCM", iv, additionalData: encoder.encode(username) }, await encryptionKey(key), encoder.encode(secret),
  );
  return encode(iv) + "." + encode(ciphertext);
}

export async function decryptTotp(key, stored, username) {
  const [iv, ciphertext] = stored.split(".").map(decode);
  const plaintext = await crypto.subtle.decrypt(
    { name: "AES-GCM", iv, additionalData: encoder.encode(username) }, await encryptionKey(key), ciphertext,
  );
  return decoder.decode(plaintext);
}
