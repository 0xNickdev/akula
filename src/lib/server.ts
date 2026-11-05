import { createHash, timingSafeEqual } from "node:crypto";

export function clientId(req: Request): string {
  // Trust the address the platform proxy sets. The first X-Forwarded-For entry is client-controlled,
  // so the last one is used as a fallback.
  const ip = req.headers.get("x-real-ip")?.trim() || req.headers.get("x-forwarded-for")?.split(",").at(-1)?.trim() || "local";
  return createHash("sha256").update(ip).digest("hex").slice(0, 24);
}

/** Without a configured token, paid actions stay closed rather than open. */
export function isAdmin(req: Request): boolean {
  const expected = process.env.AKULA_ADMIN_TOKEN;
  const got = req.headers.get("authorization")?.replace(/^Bearer /, "");
  if (!expected || !got) return false;
  const a = createHash("sha256").update(expected).digest();
  const b = createHash("sha256").update(got).digest();
  return timingSafeEqual(a, b);
}
