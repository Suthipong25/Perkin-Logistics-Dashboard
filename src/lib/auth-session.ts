/**
 * Session cookie แบบเซ็นด้วย HMAC-SHA256 (AUTH_SESSION_SECRET)
 * ใช้ Web Crypto เท่านั้น จึงรันได้ทั้งใน middleware (Edge) และ route handler (Node)
 * รูปแบบ: base64url(JSON {u, exp}) + "." + base64url(HMAC)
 */

export const SESSION_COOKIE = "perkin_session";
export const SESSION_MAX_AGE = 7 * 24 * 3600; // วินาที

const enc = new TextEncoder();

const b64url = (buf: ArrayBuffer | Uint8Array) => {
  const bytes = buf instanceof Uint8Array ? buf : new Uint8Array(buf);
  let s = "";
  for (let i = 0; i < bytes.length; i++) s += String.fromCharCode(bytes[i]);
  return btoa(s).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
};
const fromB64url = (s: string) => {
  const bin = atob(s.replace(/-/g, "+").replace(/_/g, "/"));
  return Uint8Array.from(bin, (c) => c.charCodeAt(0));
};

export function isSessionSecretValid(): boolean {
  const secret = process.env.AUTH_SESSION_SECRET;
  return typeof secret === "string" && secret.length >= 32;
}

async function hmacKey() {
  const secret = process.env.AUTH_SESSION_SECRET;
  if (!secret || secret.length < 32) throw new Error("AUTH_SESSION_SECRET ต้องยาวอย่างน้อย 32 ตัวอักษร");
  return crypto.subtle.importKey("raw", enc.encode(secret), { name: "HMAC", hash: "SHA-256" }, false, ["sign", "verify"]);
}

export async function createSession(user: string): Promise<string> {
  return createSigned(user, SESSION_MAX_AGE, "");
}

/** คืนชื่อผู้ใช้เมื่อ cookie ถูกต้องและยังไม่หมดอายุ ไม่เช่นนั้นคืน null */
export async function verifySession(token: string | undefined): Promise<string | null> {
  return verifySigned(token, "");
}

/**
 * Device cookie: บอกว่าเบราว์เซอร์นี้เคยล็อกอินเป็น user นี้สำเร็จ (ใช้ยกเว้นการล็อกระดับ User ID ตอน Login)
 * เซ็นด้วย prefix "device." แยกจาก session — token ชนิดหนึ่งจึงใช้แทนอีกชนิดไม่ได้
 */
export const DEVICE_COOKIE = "perkin_device";
export const DEVICE_MAX_AGE = 90 * 24 * 3600; // วินาที
const DEVICE_PREFIX = "device.";

export async function createDeviceToken(user: string): Promise<string> {
  return createSigned(user.toLowerCase(), DEVICE_MAX_AGE, DEVICE_PREFIX);
}

/** true เมื่อ token ถูกต้อง ยังไม่หมดอายุ และเป็นของ user นี้ (ไม่สนตัวพิมพ์) */
export async function verifyDeviceToken(token: string | undefined, user: string): Promise<boolean> {
  const u = await verifySigned(token, DEVICE_PREFIX);
  return u !== null && u === user.toLowerCase();
}

async function createSigned(user: string, maxAge: number, prefix: string): Promise<string> {
  const body = b64url(enc.encode(JSON.stringify({ u: user, exp: Math.floor(Date.now() / 1000) + maxAge })));
  const sig = await crypto.subtle.sign("HMAC", await hmacKey(), enc.encode(prefix + body));
  return `${body}.${b64url(sig)}`;
}

async function verifySigned(token: string | undefined, prefix: string): Promise<string | null> {
  if (!token) return null;
  const parts = token.split(".");
  if (parts.length !== 2) return null;
  const [body, sig] = parts;
  if (!body || !sig) return null;
  if (!isSessionSecretValid()) {
    console.error("[auth] AUTH_SESSION_SECRET missing or shorter than 32 characters");
    return null;
  }
  try {
    const ok = await crypto.subtle.verify("HMAC", await hmacKey(), fromB64url(sig), enc.encode(prefix + body));
    if (!ok) return null;
    const { u, exp } = JSON.parse(new TextDecoder().decode(fromB64url(body)));
    if (typeof u !== "string" || typeof exp !== "number" || exp < Date.now() / 1000) return null;
    return u;
  } catch {
    return null;
  }
}
