// Endpoints for n8n. Each request must carry a valid HMAC signature made
// with LENDLOOP_INBOUND_SECRET (see lib/hmac.ts); anything else gets 401.
import { httpRouter } from "convex/server";
import { ConvexError } from "convex/values";
import { internal } from "./_generated/api";
import type { Id } from "./_generated/dataModel";
import { httpAction } from "./_generated/server";
import { todayUtc } from "./lib/dates";
import { SIGNATURE_HEADER, TIMESTAMP_HEADER, verifyBody } from "./lib/hmac";

const MAX_BODY_BYTES = 10_000;

function json(status: number, body: unknown): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "content-type": "application/json" },
  });
}

type Signed = { ok: true; body: Record<string, unknown> } | { ok: false; response: Response };

async function readSigned(request: Request): Promise<Signed> {
  const raw = await request.text();
  if (raw.length > MAX_BODY_BYTES) return { ok: false, response: json(413, { error: "Body too large" }) };
  const valid = await verifyBody(
    process.env.LENDLOOP_INBOUND_SECRET ?? "",
    request.headers.get(TIMESTAMP_HEADER),
    request.headers.get(SIGNATURE_HEADER),
    raw,
  );
  if (!valid) return { ok: false, response: json(401, { error: "Missing, wrong or expired signature" }) };
  try {
    const body: unknown = raw ? JSON.parse(raw) : {};
    if (typeof body !== "object" || body === null || Array.isArray(body)) throw new Error();
    return { ok: true, body: body as Record<string, unknown> };
  } catch {
    return { ok: false, response: json(400, { error: "Body must be a JSON object" }) };
  }
}

function badRequest(e: unknown): Response {
  const message = e instanceof ConvexError ? String(e.data) : "Invalid fields";
  return json(400, { error: message });
}

const http = httpRouter();

http.route({
  path: "/n8n/overdue-loans",
  method: "POST",
  handler: httpAction(async (ctx, request) => {
    const signed = await readSigned(request);
    if (!signed.ok) return signed.response;
    const date = todayUtc();
    const loans = await ctx.runQuery(internal.automation.overdueForReminders, { date });
    return json(200, { date, loans });
  }),
});

http.route({
  path: "/n8n/automation-events",
  method: "POST",
  handler: httpAction(async (ctx, request) => {
    const signed = await readSigned(request);
    if (!signed.ok) return signed.response;
    const { key, loanId, kind, status, detail } = signed.body;
    // n8n reports notifications and reminders; delivery failures and
    // workflow errors have their own paths.
    if (kind !== "request_notification" && kind !== "overdue_reminder") {
      return json(400, { error: "kind must be request_notification or overdue_reminder" });
    }
    if (status !== "sent" && status !== "failed") return json(400, { error: "status must be sent or failed" });
    try {
      const result = await ctx.runMutation(internal.automation.recordEvent, {
        key: String(key ?? ""),
        loanId: loanId as Id<"loans">,
        kind,
        status,
        detail: typeof detail === "string" ? detail : undefined,
      });
      return json(200, { result });
    } catch (e) {
      return badRequest(e);
    }
  }),
});

http.route({
  path: "/n8n/workflow-errors",
  method: "POST",
  handler: httpAction(async (ctx, request) => {
    const signed = await readSigned(request);
    if (!signed.ok) return signed.response;
    const { executionId, workflow, node, message } = signed.body;
    const detail = [workflow, node, message].filter((part) => typeof part === "string" && part).join(" / ");
    try {
      const result = await ctx.runMutation(internal.automation.recordEvent, {
        key: `error:${String(executionId ?? Date.now())}`,
        kind: "workflow_error",
        status: "failed",
        detail: detail || "Unknown n8n error",
      });
      return json(200, { result });
    } catch (e) {
      return badRequest(e);
    }
  }),
});

export default http;
