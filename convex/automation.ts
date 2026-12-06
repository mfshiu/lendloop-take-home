// What the n8n workflows read and write, through the signed HTTP endpoints
// in http.ts. Internal functions, so the browser cannot call them.
import { ConvexError, v } from "convex/values";
import type { Id } from "./_generated/dataModel";
import { internalMutation, internalQuery, query } from "./_generated/server";
import { firstName, requireAdmin } from "./lib/auth";
import { daysBetween } from "./lib/dates";
import { automationKindValidator, automationStatusValidator } from "./model";

export function reminderKey(loanId: Id<"loans">, date: string): string {
  return `overdue:${loanId}:${date}`;
}

/** Approved loans past their end date that have not been reminded today. */
export const overdueForReminders = internalQuery({
  args: { date: v.string() },
  handler: async (ctx, { date }) => {
    const loans = await ctx.db
      .query("loans")
      .withIndex("by_status_and_end", (q) => q.eq("status", "approved").lt("endDate", date))
      .take(500);
    const due = [];
    for (const loan of loans) {
      const key = reminderKey(loan._id, date);
      const sent = await ctx.db
        .query("automationEvents")
        .withIndex("by_key", (q) => q.eq("key", key))
        .unique();
      if (sent?.status === "sent") continue;
      const borrower = await ctx.db.get(loan.borrowerId);
      if (!borrower) continue;
      due.push({
        loanId: loan._id,
        reminderKey: key,
        toolName: loan.toolName,
        endDate: loan.endDate,
        daysOverdue: daysBetween(loan.endDate, date),
        borrower: { name: firstName(borrower.name), email: borrower.email ?? null },
      });
    }
    return due;
  },
});

/**
 * Idempotent on `key`: a retried write-back finds the row and changes
 * nothing, except that a later success replaces an earlier failure.
 */
export const recordEvent = internalMutation({
  args: {
    key: v.string(),
    loanId: v.optional(v.id("loans")),
    kind: automationKindValidator,
    status: automationStatusValidator,
    detail: v.optional(v.string()),
  },
  handler: async (ctx, args) => {
    if (args.key.length === 0 || args.key.length > 200) throw new ConvexError("key must be 1 to 200 characters.");
    const detail = args.detail?.slice(0, 300);
    const existing = await ctx.db
      .query("automationEvents")
      .withIndex("by_key", (q) => q.eq("key", args.key))
      .unique();
    if (existing) {
      if (existing.status === "failed" && args.status === "sent") {
        await ctx.db.patch(existing._id, { status: "sent", detail });
        return "updated" as const;
      }
      return "duplicate" as const;
    }
    if (args.loanId && !(await ctx.db.get(args.loanId))) throw new ConvexError("Unknown loan.");
    await ctx.db.insert("automationEvents", { ...args, detail });
    return "recorded" as const;
  },
});

/** For the admin page: anything the automations could not do. */
export const recentFailures = query({
  args: {},
  handler: async (ctx) => {
    await requireAdmin(ctx);
    const events = await ctx.db
      .query("automationEvents")
      .withIndex("by_status", (q) => q.eq("status", "failed"))
      .order("desc")
      .take(20);
    const outbox = await ctx.db
      .query("outbox")
      .withIndex("by_status", (q) => q.eq("status", "failed"))
      .order("desc")
      .take(20);
    return {
      events: events.map((e) => ({ _id: e._id, kind: e.kind, detail: e.detail ?? "", at: e._creationTime })),
      deliveries: outbox.map((o) => ({
        _id: o._id,
        event: o.event,
        attempts: o.attempts,
        lastError: o.lastError ?? "",
        at: o._creationTime,
      })),
    };
  },
});
