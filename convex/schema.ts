import { defineSchema, defineTable } from "convex/server";
import { v } from "convex/values";
import {
  automationKindValidator,
  automationStatusValidator,
  categoryValidator,
  conditionValidator,
  loanEventValidator,
  loanStatusValidator,
  outboxStatusValidator,
  roleValidator,
} from "./model";

export default defineSchema({
  // One row per Clerk user, created on first sign-in. The role lives here,
  // not in Clerk metadata, so only Convex code decides who is an admin.
  users: defineTable({
    tokenIdentifier: v.string(),
    name: v.string(),
    email: v.optional(v.string()),
    role: roleValidator,
    trustedLender: v.boolean(),
  })
    .index("by_token", ["tokenIdentifier"])
    .index("by_email", ["email"]),

  tools: defineTable({
    ownerId: v.id("users"),
    name: v.string(),
    category: categoryValidator,
    condition: conditionValidator,
    description: v.string(),
  })
    .index("by_owner", ["ownerId"])
    .index("by_category", ["category"]),

  // A borrow request and, once approved, the loan itself. Dates are UTC
  // calendar days (YYYY-MM-DD), so string order is date order.
  loans: defineTable({
    toolId: v.id("tools"),
    // Kept so the loan history still reads well after a listing is removed.
    toolName: v.string(),
    ownerId: v.id("users"),
    borrowerId: v.id("users"),
    startDate: v.string(),
    endDate: v.string(),
    status: loanStatusValidator,
    decidedAt: v.optional(v.number()),
    returnedAt: v.optional(v.number()),
  })
    .index("by_tool", ["toolId"])
    .index("by_owner", ["ownerId"])
    .index("by_borrower", ["borrowerId"])
    .index("by_status_and_end", ["status", "endDate"]),

  // Loan events waiting to be (or already) delivered to n8n. The row id is
  // the event id n8n sees, so a redelivery carries the same id.
  outbox: defineTable({
    loanId: v.id("loans"),
    event: loanEventValidator,
    payload: v.string(),
    status: outboxStatusValidator,
    attempts: v.number(),
    lastError: v.optional(v.string()),
  })
    .index("by_status", ["status"])
    .index("by_loan", ["loanId"]),

  // What the automations did, written back by n8n (or by Convex when a
  // delivery gives up). `key` makes every write-back idempotent.
  automationEvents: defineTable({
    key: v.string(),
    loanId: v.optional(v.id("loans")),
    kind: automationKindValidator,
    status: automationStatusValidator,
    detail: v.optional(v.string()),
  })
    .index("by_key", ["key"])
    .index("by_loan", ["loanId"])
    .index("by_status", ["status"]),
});
