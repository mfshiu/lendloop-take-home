// HMAC-SHA256 request signing shared by both directions:
//   Convex -> n8n  (loan events, signed with LENDLOOP_OUTBOUND_SECRET)
//   n8n -> Convex  (HTTP endpoints, signed with LENDLOOP_INBOUND_SECRET)
//
// signature = hex(HMAC_SHA256(secret, `${timestamp}.${rawBody}`))
// sent as   x-lendloop-timestamp: <unix seconds>
//           x-lendloop-signature: sha256=<hex>
// The timestamp is signed too, and a request older than five minutes is
// refused, so a captured request cannot be replayed later.

export const TIMESTAMP_HEADER = "x-lendloop-timestamp";
export const SIGNATURE_HEADER = "x-lendloop-signature";
export const MAX_SKEW_SECONDS = 300;

const encoder = new TextEncoder();

export async function hmacHex(secret: string, message: string): Promise<string> {
  const key = await crypto.subtle.importKey(
    "raw",
    encoder.encode(secret),
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign"],
  );
  const signature = await crypto.subtle.sign("HMAC", key, encoder.encode(message));
  return Array.from(new Uint8Array(signature), (b) => b.toString(16).padStart(2, "0")).join("");
}

/** Compares in time that does not depend on where the strings differ. */
export function constantTimeEqual(a: string, b: string): boolean {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return diff === 0;
}

export async function signBody(
  secret: string,
  rawBody: string,
  nowMs: number = Date.now(),
): Promise<Record<string, string>> {
  const timestamp = String(Math.floor(nowMs / 1000));
  const signature = await hmacHex(secret, `${timestamp}.${rawBody}`);
  return { [TIMESTAMP_HEADER]: timestamp, [SIGNATURE_HEADER]: `sha256=${signature}` };
}

export async function verifyBody(
  secret: string,
  timestamp: string | null,
  signatureHeader: string | null,
  rawBody: string,
  nowMs: number = Date.now(),
): Promise<boolean> {
  if (!secret || !timestamp || !signatureHeader?.startsWith("sha256=")) return false;
  const sentAt = Number(timestamp);
  if (!Number.isInteger(sentAt)) return false;
  if (Math.abs(nowMs / 1000 - sentAt) > MAX_SKEW_SECONDS) return false;
  const expected = await hmacHex(secret, `${timestamp}.${rawBody}`);
  return constantTimeEqual(signatureHeader.slice("sha256=".length), expected);
}
