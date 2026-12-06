import { ConvexError, v } from "convex/values";
import type { Doc } from "./_generated/dataModel";
import { mutation, query, type QueryCtx } from "./_generated/server";
import { firstName, requireAdmin, requireUser } from "./lib/auth";
import { assertDate, daysBetween, rangesOverlap, todayUtc } from "./lib/dates";
import { openLoans, recentActivity } from "./lib/loans";
import { enqueueLoanEvent } from "./notifications";

const MAX_LOAN_DAYS = 30;

async function describe(ctx: QueryCtx, loan: Doc<"loans">) {
  const [owner, borrower] = await Promise.all([ctx.db.get(loan.ownerId), ctx.db.get(loan.borrowerId)]);
  const today = todayUtc();
  return {
    _id: loan._id,
    toolName: loan.toolName,
    startDate: loan.startDate,
    endDate: loan.endDate,
    status: loan.status,
    ownerName: owner ? firstName(owner.name) : "Former member",
    borrowerName: borrower ? firstName(borrower.name) : "Former member",
    overdue: loan.status === "approved" && loan.endDate < today,
    activity: await recentActivity(ctx, loan._id),
  };
}

export const request = mutation({
  args: { toolId: v.id("tools"), startDate: v.string(), endDate: v.string() },
  handler: async (ctx, { toolId, startDate, endDate }) => {
    const me = await requireUser(ctx);
    assertDate(startDate, "Start date");
    assertDate(endDate, "End date");
    if (startDate < todayUtc()) throw new ConvexError("The start date has already passed.");
    if (endDate < startDate) throw new ConvexError("The end date is before the start date.");
    if (daysBetween(startDate, endDate) + 1 > MAX_LOAN_DAYS) {
      throw new ConvexError(`Loans can last at most ${MAX_LOAN_DAYS} days.`);
    }
    const tool = await ctx.db.get(toolId);
    if (!tool) throw new ConvexError("That listing no longer exists.");
    if (tool.ownerId === me._id) throw new ConvexError("You can't borrow your own tool.");

    const range = { startDate, endDate };
    if ((await openLoans(ctx, toolId)).some((loan) => rangesOverlap(loan, range))) {
      throw new ConvexError("The tool is already booked for some of those days.");
    }
    const mine = await ctx.db
      .query("loans")
      .withIndex("by_borrower", (q) => q.eq("borrowerId", me._id))
      .collect();
    if (mine.some((loan) => loan.toolId === toolId && loan.status === "requested")) {
      throw new ConvexError("You already have a pending request for this tool.");
    }

    const loanId = await ctx.db.insert("loans", {
      toolId,
      toolName: tool.name,
      ownerId: tool.ownerId,
      borrowerId: me._id,
      startDate,
      endDate,
      status: "requested",
    });
    await enqueueLoanEvent(ctx, loanId, "loan.requested");
    return loanId;
  },
});

/** The lender approves or declines a pending request for their own tool. */
export const decide = mutation({
  args: { loanId: v.id("loans"), decision: v.union(v.literal("approved"), v.literal("declined")) },
  handler: async (ctx, { loanId, decision }) => {
    const me = await requireUser(ctx);
    const loan = await ctx.db.get(loanId);
    if (!loan || loan.ownerId !== me._id) throw new ConvexError("You can only answer requests for your own tools.");
    if (loan.status !== "requested") throw new ConvexError("This request has already been answered.");
    if (decision === "approved") {
      if (loan.endDate < todayUtc()) throw new ConvexError("These dates have already passed.");
      const clash = (await openLoans(ctx, loan.toolId)).some((other) => rangesOverlap(other, loan));
      if (clash) throw new ConvexError("You already approved another loan for some of those days.");
    }
    await ctx.db.patch(loanId, { status: decision, decidedAt: Date.now() });
    await enqueueLoanEvent(ctx, loanId, decision === "approved" ? "loan.approved" : "loan.declined");
  },
});

/** The borrower withdraws a request that has not been answered yet. */
export const cancel = mutation({
  args: { loanId: v.id("loans") },
  handler: async (ctx, { loanId }) => {
    const me = await requireUser(ctx);
    const loan = await ctx.db.get(loanId);
    if (!loan || loan.borrowerId !== me._id) throw new ConvexError("You can only cancel your own requests.");
    if (loan.status !== "requested") throw new ConvexError("Only pending requests can be cancelled.");
    await ctx.db.patch(loanId, { status: "cancelled", decidedAt: Date.now() });
    await enqueueLoanEvent(ctx, loanId, "loan.cancelled");
  },
});

/** The lender confirms the tool came back. */
export const markReturned = mutation({
  args: { loanId: v.id("loans") },
  handler: async (ctx, { loanId }) => {
    const me = await requireUser(ctx);
    const loan = await ctx.db.get(loanId);
    if (!loan || loan.ownerId !== me._id) throw new ConvexError("Only the lender can mark a loan returned.");
    if (loan.status !== "approved") throw new ConvexError("Only an approved loan can be returned.");
    await ctx.db.patch(loanId, { status: "returned", returnedAt: Date.now() });
    await enqueueLoanEvent(ctx, loanId, "loan.returned");
  },
});

export const myRequests = query({
  args: {},
  handler: async (ctx) => {
    const me = await requireUser(ctx);
    const loans = await ctx.db
      .query("loans")
      .withIndex("by_borrower", (q) => q.eq("borrowerId", me._id))
      .order("desc")
      .take(100);
    return await Promise.all(loans.map((loan) => describe(ctx, loan)));
  },
});

export const incoming = query({
  args: {},
  handler: async (ctx) => {
    const me = await requireUser(ctx);
    const loans = await ctx.db
      .query("loans")
      .withIndex("by_owner", (q) => q.eq("ownerId", me._id))
      .order("desc")
      .take(100);
    return await Promise.all(loans.map((loan) => describe(ctx, loan)));
  },
});

export const all = query({
  args: {},
  handler: async (ctx) => {
    await requireAdmin(ctx);
    const loans = await ctx.db.query("loans").order("desc").take(200);
    return await Promise.all(loans.map((loan) => describe(ctx, loan)));
  },
});
