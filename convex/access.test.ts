/// <reference types="vite/client" />
// Access rules are enforced in Convex functions; these tests call them the
// way a browser would, as different signed-in users.
import { convexTest } from "convex-test";
import { describe, expect, test } from "vitest";
import { api, internal } from "./_generated/api";
import schema from "./schema";
import { todayUtc } from "./lib/dates";

const modules = import.meta.glob("./**/*.ts");

function addDays(days: number): string {
  return todayUtc(Date.now() + days * 24 * 60 * 60 * 1000);
}

async function setup() {
  const t = convexTest(schema, modules);
  const ann = t.withIdentity({ tokenIdentifier: "clerk|ann", name: "Ann Lee", email: "ann@example.com" });
  const bob = t.withIdentity({ tokenIdentifier: "clerk|bob", name: "Bob Ray", email: "bob@example.com" });
  const cat = t.withIdentity({ tokenIdentifier: "clerk|cat", name: "Cat Admin", email: "cat@example.com" });
  for (const user of [ann, bob, cat]) await user.mutation(api.users.store, {});
  await t.mutation(internal.users.setRole, { email: "cat@example.com", role: "admin" });
  const drill = await ann.mutation(api.tools.create, {
    name: "Cordless drill",
    category: "power_tools",
    condition: "good",
    description: "Two batteries included.",
  });
  return { t, ann, bob, cat, drill };
}

describe("public page", () => {
  test("shows names and categories only, to anyone", async () => {
    const { t } = await setup();
    const tools = await t.query(api.tools.listPublic, {});
    expect(tools).toHaveLength(1);
    expect(Object.keys(tools[0]).sort()).toEqual(["_id", "category", "name"]);
  });

  test("the signed-in list refuses anonymous callers", async () => {
    const { t } = await setup();
    await expect(t.query(api.tools.listAll, {})).rejects.toThrow(/sign in/);
  });
});

describe("listings", () => {
  test("only the owner can edit; admins can remove any listing", async () => {
    const { bob, cat, drill } = await setup();
    const edit = { toolId: drill, name: "Mine now", category: "garden", condition: "worn", description: "" } as const;
    await expect(bob.mutation(api.tools.update, edit)).rejects.toThrow(/your own listings/);
    await expect(cat.mutation(api.tools.update, edit)).rejects.toThrow(/your own listings/);
    await expect(bob.mutation(api.tools.remove, { toolId: drill })).rejects.toThrow(/your own listings/);
    await cat.mutation(api.tools.remove, { toolId: drill });
    expect(await cat.query(api.tools.listAll, {})).toHaveLength(0);
  });

  test("users cannot make themselves admin or trusted", async () => {
    const { ann, bob } = await setup();
    const me = await bob.query(api.users.me, {});
    await expect(bob.mutation(api.users.setTrustedLender, { userId: me!._id, trusted: true })).rejects.toThrow(/admins/);
    await expect(ann.query(api.users.list, {})).rejects.toThrow(/admins/);
    await expect(ann.query(api.loans.all, {})).rejects.toThrow(/admins/);
  });

  test("an admin can mark a Trusted Lender, and borrowers see it", async () => {
    const { ann, bob, cat } = await setup();
    const annId = (await ann.query(api.users.me, {}))!._id;
    await cat.mutation(api.users.setTrustedLender, { userId: annId, trusted: true });
    const [drill] = await bob.query(api.tools.listAll, {});
    expect(drill.ownerTrusted).toBe(true);
    expect(drill.ownerName).toBe("Ann");
  });
});

describe("loans", () => {
  test("full happy path: request, approve, return", async () => {
    const { ann, bob, drill } = await setup();
    const loanId = await bob.mutation(api.loans.request, { toolId: drill, startDate: addDays(1), endDate: addDays(3) });
    expect((await ann.query(api.loans.incoming, {}))[0].status).toBe("requested");
    await ann.mutation(api.loans.decide, { loanId, decision: "approved" });
    expect((await bob.query(api.tools.listAll, {}))[0].availability).toBe("reserved");
    await ann.mutation(api.loans.markReturned, { loanId });
    expect((await bob.query(api.loans.myRequests, {}))[0].status).toBe("returned");
  });

  test("borrowers cannot approve or return, and nobody borrows their own tool", async () => {
    const { ann, bob, cat, drill } = await setup();
    await expect(
      ann.mutation(api.loans.request, { toolId: drill, startDate: addDays(1), endDate: addDays(2) }),
    ).rejects.toThrow(/own tool/);
    const loanId = await bob.mutation(api.loans.request, { toolId: drill, startDate: addDays(1), endDate: addDays(2) });
    await expect(bob.mutation(api.loans.decide, { loanId, decision: "approved" })).rejects.toThrow(/your own tools/);
    await expect(cat.mutation(api.loans.decide, { loanId, decision: "approved" })).rejects.toThrow(/your own tools/);
    await ann.mutation(api.loans.decide, { loanId, decision: "approved" });
    await expect(bob.mutation(api.loans.markReturned, { loanId })).rejects.toThrow(/Only the lender/);
  });

  test("overlapping dates are refused once a loan is approved", async () => {
    const { ann, bob, cat, drill } = await setup();
    const first = await bob.mutation(api.loans.request, { toolId: drill, startDate: addDays(2), endDate: addDays(5) });
    await ann.mutation(api.loans.decide, { loanId: first, decision: "approved" });
    await expect(
      cat.mutation(api.loans.request, { toolId: drill, startDate: addDays(4), endDate: addDays(6) }),
    ).rejects.toThrow(/already booked/);
    await cat.mutation(api.loans.request, { toolId: drill, startDate: addDays(6), endDate: addDays(7) });
  });

  test("bad dates are refused", async () => {
    const { bob, drill } = await setup();
    const request = (startDate: string, endDate: string) =>
      bob.mutation(api.loans.request, { toolId: drill, startDate, endDate });
    await expect(request(addDays(-1), addDays(1))).rejects.toThrow(/already passed/);
    await expect(request(addDays(3), addDays(1))).rejects.toThrow(/before the start/);
    await expect(request("2026-02-30", addDays(1))).rejects.toThrow(/valid date/);
    await expect(request(addDays(1), addDays(40))).rejects.toThrow(/at most 30 days/);
  });

  test("each loan change queues one minimal event for n8n", async () => {
    const { t, bob, drill } = await setup();
    const loanId = await bob.mutation(api.loans.request, { toolId: drill, startDate: addDays(1), endDate: addDays(2) });
    const rows = await t.run((ctx) => ctx.db.query("outbox").collect());
    expect(rows).toHaveLength(1);
    const payload = JSON.parse(rows[0].payload);
    expect(payload).toMatchObject({
      eventId: rows[0]._id,
      event: "loan.requested",
      loanId,
      toolName: "Cordless drill",
      recipient: { name: "Ann", email: "ann@example.com" },
    });
    expect(Object.keys(payload).sort()).toEqual(
      ["endDate", "event", "eventId", "loanId", "occurredAt", "recipient", "startDate", "toolName"],
    );
  });
});
