import type { Doc, Id } from "../_generated/dataModel";
import type { QueryCtx } from "../_generated/server";
import { todayUtc } from "./dates";

export type Availability = "available" | "reserved" | "on_loan";

/** Approved loans that have not come back yet, i.e. the tool's bookings. */
export async function openLoans(ctx: QueryCtx, toolId: Id<"tools">): Promise<Doc<"loans">[]> {
  const loans = await ctx.db
    .query("loans")
    .withIndex("by_tool", (q) => q.eq("toolId", toolId))
    .collect();
  return loans.filter((loan) => loan.status === "approved");
}

export async function availability(ctx: QueryCtx, toolId: Id<"tools">): Promise<Availability> {
  const today = todayUtc();
  const open = await openLoans(ctx, toolId);
  if (open.some((loan) => loan.startDate <= today)) return "on_loan";
  if (open.length > 0) return "reserved";
  return "available";
}

/** The latest few automation results for a loan, for the "activity" line. */
export async function recentActivity(ctx: QueryCtx, loanId: Id<"loans">) {
  const events = await ctx.db
    .query("automationEvents")
    .withIndex("by_loan", (q) => q.eq("loanId", loanId))
    .order("desc")
    .take(3);
  return events.map((e) => ({ kind: e.kind, status: e.status, at: e._creationTime }));
}
