// Loan events go to n8n through an outbox: the mutation that changes a loan
// also writes the event, and a scheduled action delivers it, signed, with
// retries. If every attempt fails the loan shows a failed delivery, so
// nothing fails silently.
import { v } from "convex/values";
import { internal } from "./_generated/api";
import type { Id } from "./_generated/dataModel";
import {
  internalAction,
  internalMutation,
  internalQuery,
  type MutationCtx,
} from "./_generated/server";
import { firstName } from "./lib/auth";
import { signBody } from "./lib/hmac";
import type { LoanEvent } from "./model";

const MAX_ATTEMPTS = 5;
// 30 s, 1 min, 2 min, 4 min between attempts.
const BASE_DELAY_MS = 30_000;

const DEFAULT_RECIPIENT: Record<LoanEvent, "owner" | "borrower"> = {
  "loan.requested": "owner",
  "loan.approved": "borrower",
  "loan.declined": "borrower",
  "loan.cancelled": "owner",
  "loan.returned": "borrower",
};

export async function enqueueLoanEvent(
  ctx: MutationCtx,
  loanId: Id<"loans">,
  event: LoanEvent,
  to: "owner" | "borrower" = DEFAULT_RECIPIENT[event],
): Promise<void> {
  const loan = await ctx.db.get(loanId);
  if (!loan) return;
  const recipient = await ctx.db.get(to === "owner" ? loan.ownerId : loan.borrowerId);
  if (!recipient) return;
  const outboxId = await ctx.db.insert("outbox", {
    loanId,
    event,
    payload: "",
    status: "pending",
    attempts: 0,
  });
  // Only what the message needs: a first name and an address to reach them,
  // the tool and the dates. No user ids, roles, descriptions or other people.
  const payload = JSON.stringify({
    eventId: outboxId,
    event,
    loanId,
    toolName: loan.toolName,
    startDate: loan.startDate,
    endDate: loan.endDate,
    recipient: { name: firstName(recipient.name), email: recipient.email ?? null },
    occurredAt: new Date().toISOString(),
  });
  await ctx.db.patch(outboxId, { payload });
  await ctx.scheduler.runAfter(0, internal.notifications.deliver, { outboxId });
}

export const getOutbox = internalQuery({
  args: { outboxId: v.id("outbox") },
  handler: async (ctx, { outboxId }) => await ctx.db.get(outboxId),
});

export const deliver = internalAction({
  args: { outboxId: v.id("outbox") },
  handler: async (ctx, { outboxId }) => {
    const row = await ctx.runQuery(internal.notifications.getOutbox, { outboxId });
    if (!row || row.status !== "pending") return;
    const url = process.env.N8N_LOAN_EVENTS_URL;
    const secret = process.env.LENDLOOP_OUTBOUND_SECRET;
    if (!url || !secret) {
      // Automation not configured (e.g. a fresh local setup): note it, don't retry.
      await ctx.runMutation(internal.notifications.markSkipped, { outboxId });
      return;
    }
    let error: string;
    try {
      const headers = await signBody(secret, row.payload);
      const response = await fetch(url, {
        method: "POST",
        headers: { "content-type": "application/json", ...headers },
        body: row.payload,
        signal: AbortSignal.timeout(10_000),
      });
      if (response.ok) {
        await ctx.runMutation(internal.notifications.markDelivered, { outboxId });
        return;
      }
      error = `n8n answered HTTP ${response.status}`;
    } catch (e) {
      error = e instanceof Error ? e.message : String(e);
    }
    await ctx.runMutation(internal.notifications.markAttemptFailed, { outboxId, error });
  },
});

export const markDelivered = internalMutation({
  args: { outboxId: v.id("outbox") },
  handler: async (ctx, { outboxId }) => {
    const row = await ctx.db.get(outboxId);
    if (!row) return;
    await ctx.db.patch(outboxId, { status: "delivered", attempts: row.attempts + 1 });
  },
});

export const markSkipped = internalMutation({
  args: { outboxId: v.id("outbox") },
  handler: async (ctx, { outboxId }) => {
    await ctx.db.patch(outboxId, { status: "skipped", lastError: "n8n is not configured" });
  },
});

export const markAttemptFailed = internalMutation({
  args: { outboxId: v.id("outbox"), error: v.string() },
  handler: async (ctx, { outboxId, error }) => {
    const row = await ctx.db.get(outboxId);
    if (!row || row.status !== "pending") return;
    const attempts = row.attempts + 1;
    const lastError = error.slice(0, 300);
    if (attempts < MAX_ATTEMPTS) {
      await ctx.db.patch(outboxId, { attempts, lastError });
      await ctx.scheduler.runAfter(BASE_DELAY_MS * 2 ** (attempts - 1), internal.notifications.deliver, {
        outboxId,
      });
      return;
    }
    await ctx.db.patch(outboxId, { attempts, lastError, status: "failed" });
    await ctx.db.insert("automationEvents", {
      key: `delivery:${outboxId}`,
      loanId: row.loanId,
      kind: "webhook_delivery",
      status: "failed",
      detail: `${row.event}: ${lastError}`,
    });
  },
});
