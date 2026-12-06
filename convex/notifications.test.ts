/// <reference types="vite/client" />
// Delivery of loan events to n8n: signed, retried, and visible when it fails.
import { convexTest } from "convex-test";
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import { api } from "./_generated/api";
import schema from "./schema";
import { todayUtc } from "./lib/dates";
import { SIGNATURE_HEADER, TIMESTAMP_HEADER, verifyBody } from "./lib/hmac";

const modules = import.meta.glob("./**/*.ts");
const SECRET = "test-outbound-secret";

beforeEach(() => {
  vi.useFakeTimers();
  vi.stubEnv("LENDLOOP_OUTBOUND_SECRET", SECRET);
  vi.stubEnv("N8N_LOAN_EVENTS_URL", "https://n8n.example.test/webhook/lendloop-loan-events");
});
afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

async function requestALoan() {
  const t = convexTest(schema, modules);
  const ann = t.withIdentity({ tokenIdentifier: "clerk|ann", name: "Ann Lee", email: "ann@example.com" });
  const bob = t.withIdentity({ tokenIdentifier: "clerk|bob", name: "Bob Ray", email: "bob@example.com" });
  await ann.mutation(api.users.store, {});
  await bob.mutation(api.users.store, {});
  const toolId = await ann.mutation(api.tools.create, {
    name: "Tent", category: "camping", condition: "good", description: "Sleeps four.",
  });
  const tomorrow = todayUtc(Date.now() + 86_400_000);
  const loanId = await bob.mutation(api.loans.request, { toolId, startDate: tomorrow, endDate: tomorrow });
  return { t, ann, bob, loanId };
}

describe("delivery to n8n", () => {
  test("posts the event with a signature n8n can verify", async () => {
    const calls: { headers: Headers; body: string }[] = [];
    vi.stubGlobal("fetch", async (_url: string, init: RequestInit) => {
      calls.push({ headers: new Headers(init.headers), body: String(init.body) });
      return new Response("ok", { status: 200 });
    });
    const { t } = await requestALoan();
    await t.finishAllScheduledFunctions(vi.runAllTimers);
    expect(calls).toHaveLength(1);
    const { headers, body } = calls[0];
    const valid = await verifyBody(SECRET, headers.get(TIMESTAMP_HEADER), headers.get(SIGNATURE_HEADER), body);
    expect(valid).toBe(true);
    const [row] = await t.run((ctx) => ctx.db.query("outbox").collect());
    expect(row.status).toBe("delivered");
  });

  test("retries five times, then shows the failure on the loan", async () => {
    let attempts = 0;
    vi.stubGlobal("fetch", async () => {
      attempts++;
      return new Response("down", { status: 503 });
    });
    const { t, ann } = await requestALoan();
    await t.finishAllScheduledFunctions(vi.runAllTimers);
    expect(attempts).toBe(5);
    const [row] = await t.run((ctx) => ctx.db.query("outbox").collect());
    expect(row).toMatchObject({ status: "failed", attempts: 5, lastError: "n8n answered HTTP 503" });
    const [loan] = await ann.query(api.loans.incoming, {});
    expect(loan.activity).toMatchObject([{ kind: "webhook_delivery", status: "failed" }]);
  });

  test("without n8n configured the event is marked skipped, not retried", async () => {
    vi.stubEnv("N8N_LOAN_EVENTS_URL", "");
    const fetchSpy = vi.fn();
    vi.stubGlobal("fetch", fetchSpy);
    const { t } = await requestALoan();
    await t.finishAllScheduledFunctions(vi.runAllTimers);
    expect(fetchSpy).not.toHaveBeenCalled();
    const [row] = await t.run((ctx) => ctx.db.query("outbox").collect());
    expect(row.status).toBe("skipped");
  });
});
