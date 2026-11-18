import crypto from "node:crypto";
import { config } from "./config";

// Staff sessions: a signed cookie, no user table needed for a single restaurant.
export const SESSION_COOKIE = "dg_staff";
const MAX_AGE_S = 60 * 60 * 24 * 30; // 30 days — the tablet behind the counter stays signed in

function sign(value: string): string {
  return crypto.createHmac("sha256", config.sessionSecret).update(value).digest("base64url");
}

export function createSessionToken(): string {
  const expires = Math.floor(Date.now() / 1000) + MAX_AGE_S;
  const payload = `staff.${expires}`;
  return `${payload}.${sign(payload)}`;
}

export function verifySessionToken(token: string | undefined): boolean {
  if (!token) return false;
  const i = token.lastIndexOf(".");
  if (i < 0) return false;
  const payload = token.slice(0, i);
  const sig = token.slice(i + 1);
  const expected = sign(payload);
  if (sig.length !== expected.length || !crypto.timingSafeEqual(Buffer.from(sig), Buffer.from(expected))) return false;
  const expires = Number(payload.split(".")[1]);
  return Number.isFinite(expires) && expires > Date.now() / 1000;
}

export function checkPasscode(input: string): boolean {
  const a = Buffer.from(input);
  const b = Buffer.from(config.staffPasscode);
  return a.length === b.length && crypto.timingSafeEqual(a, b);
}

export const sessionMaxAge = MAX_AGE_S;
