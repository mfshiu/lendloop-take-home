/// <reference types="vite/client" />
// The n8n endpoints: signatures, replay window, idempotent write-backs.
import { convexTest } from "convex-test";
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import { api } from "./_generated/api";
import type { Id } from "./_generated/dataModel";
import schema from "./schema";
import { todayUtc } from "./lib/dates";
import { signBody } from "./lib/hmac";

const modules = import.meta.glob("./**/*.ts");
const SECRET = "test-inbound-secret";

beforeEach(() => {
  vi.stubEnv("LENDLOOP_INBOUND_SECRET", SECRET);
});
afterEach(() => {
  vi.unstubAllEnvs();
});

async function post(t: ReturnType<typeof convexTest>, path: string, body: unknown, secret = SECRET, nowMs?: number) {
  const raw = JSON.stringify(body);
  const headers = await signBody(secret, raw, nowMs);
  return await t.fetch(path, { method: "POST", headers: { "content-type": "application/json", ...headers }, body: raw });
}

/** A loan that ended three days ago, inserted directly (requests can't start in the past). */
async function overdueLoan(t: ReturnType<typeof convexTest>) {
  return await t.run(async (ctx) => {
    const ann = await ctx.db.insert("users", {
      tokenIdentifier: "clerk|ann", name: "Ann Lee", email: "ann@example.com", role: "user", trustedLender: false,
    });
    const bob = await ctx.db.insert("users", {
      tokenIdentifier: "clerk|bob", name: "Bob Ray", email: "bob@example.com", role: "user", trustedLender: false,
    });
    const tool = await ctx.db.insert("tools", {
      ownerId: ann, name: "Ladder", category: "hand_tools", condition: "good", description: "",
    });
    const day = (offset: number) => todayUtc(Date.now() + offset * 86_400_000);
    return await ctx.db.insert("loans", {
      toolId: tool, toolName: "Ladder", ownerId: ann, borrowerId: bob,
      startDate: day(-6), endDate: day(-3), status: "approved",
    });
  });
}

describe("signatures", () => {
  test("unsigned, wrongly signed and stale requests get 401", async () => {
    const t = convexTest(schema, modules);
    const unsigned = await t.fetch("/n8n/overdue-loans", { method: "POST", body: "{}" });
    expect(unsigned.status).toBe(401);
    expect((await post(t, "/n8n/overdue-loans", {}, "wrong-secret")).status).toBe(401);
    const tenMinutesAgo = Date.now() - 10 * 60 * 1000;
    expect((await post(t, "/n8n/overdue-loans", {}, SECRET, tenMinutesAgo)).status).toBe(401);
  });

  test("a body changed after signing is refused", async () => {
    const t = convexTest(schema, modules);
    const headers = await signBody(SECRET, JSON.stringify({ a: 1 }));
    const tampered = await t.fetch("/n8n/overdue-loans", { method: "POST", headers, body: JSON.stringify({ a: 2 }) });
    expect(tampered.status).toBe(401);
  });
});

describe("overdue reminders", () => {
  test("lists overdue loans with only what a reminder needs", async () => {
    const t = convexTest(schema, modules);
    const loanId = await overdueLoan(t);
    const response = await post(t, "/n8n/overdue-loans", {});
    expect(response.status).toBe(200);
    const { date, loans } = await response.json();
    expect(date).toBe(todayUtc());
    expect(loans).toEqual([
      {
        loanId,
        reminderKey: `overdue:${loanId}:${date}`,
        toolName: "Ladder",
        endDate: todayUtc(Date.now() - 3 * 86_400_000),
        daysOverdue: 3,
        borrower: { name: "Bob", email: "bob@example.com" },
      },
    ]);
  });

  test("write-back is idempotent and stops a second reminder the same day", async () => {
    const t = convexTest(schema, modules);
    const loanId = await overdueLoan(t);
    const key = `overdue:${loanId}:${todayUtc()}`;
    const report = { key, loanId, kind: "overdue_reminder", status: "sent", detail: "mock email" };
    expect(await (await post(t, "/n8n/automation-events", report)).json()).toEqual({ result: "recorded" });
    expect(await (await post(t, "/n8n/automation-events", report)).json()).toEqual({ result: "duplicate" });
    const events = await t.run((ctx) => ctx.db.query("automationEvents").collect());
    expect(events).toHaveLength(1);
    const { loans } = await (await post(t, "/n8n/overdue-loans", {})).json();
    expect(loans).toEqual([]);
  });

  test("a retry that succeeds replaces the earlier failure", async () => {
    const t = convexTest(schema, modules);
    const loanId = await overdueLoan(t);
    const key = `overdue:${loanId}:${todayUtc()}`;
    await post(t, "/n8n/automation-events", { key, loanId, kind: "overdue_reminder", status: "failed" });
    const retry = await post(t, "/n8n/automation-events", { key, loanId, kind: "overdue_reminder", status: "sent" });
    expect(await retry.json()).toEqual({ result: "updated" });
  });

  test("the bonus activity line shows on the borrower's loan", async () => {
    const t = convexTest(schema, modules);
    const loanId = await overdueLoan(t);
    await post(t, "/n8n/automation-events", {
      key: `overdue:${loanId}:${todayUtc()}`, loanId, kind: "overdue_reminder", status: "sent",
    });
    const bob = t.withIdentity({ tokenIdentifier: "clerk|bob" });
    const [loan] = await bob.query(api.loans.myRequests, {});
    expect(loan.overdue).toBe(true);
    expect(loan.activity).toMatchObject([{ kind: "overdue_reminder", status: "sent" }]);
  });
});

describe("bad input", () => {
  test("unknown kinds, unknown loans and malformed ids get 400", async () => {
    const t = convexTest(schema, modules);
    const loanId = await overdueLoan(t);
    const send = (body: Record<string, unknown>) => post(t, "/n8n/automation-events", body);
    expect((await send({ key: "k", loanId, kind: "workflow_error", status: "failed" })).status).toBe(400);
    expect((await send({ key: "k", loanId: "not-an-id", kind: "overdue_reminder", status: "sent" })).status).toBe(400);
    await t.run((ctx) => ctx.db.delete(loanId as Id<"loans">));
    expect((await send({ key: "k", loanId, kind: "overdue_reminder", status: "sent" })).status).toBe(400);
  });

  test("workflow errors are recorded once per execution", async () => {
    const t = convexTest(schema, modules);
    const error = { executionId: "42", workflow: "LendLoop - Overdue reminders", node: "Fetch", message: "timeout" };
    expect(await (await post(t, "/n8n/workflow-errors", error)).json()).toEqual({ result: "recorded" });
    expect(await (await post(t, "/n8n/workflow-errors", error)).json()).toEqual({ result: "duplicate" });
  });
});
