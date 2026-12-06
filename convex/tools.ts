import { ConvexError, v } from "convex/values";
import { mutation, query } from "./_generated/server";
import { firstName, requireUser } from "./lib/auth";
import { availability, openLoans } from "./lib/loans";
import { enqueueLoanEvent } from "./notifications";
import { categoryValidator, conditionValidator } from "./model";

const MAX_TOOLS = 200;

function cleanFields(fields: { name: string; description: string }) {
  const name = fields.name.trim();
  const description = fields.description.trim();
  if (name.length < 2 || name.length > 60) {
    throw new ConvexError("Tool name must be 2 to 60 characters.");
  }
  if (description.length > 280) {
    throw new ConvexError("Keep the description under 280 characters.");
  }
  return { name, description };
}

/** For the signed-out home page: tool names and categories, nothing about owners. */
export const listPublic = query({
  args: {},
  handler: async (ctx) => {
    const tools = await ctx.db.query("tools").order("desc").take(MAX_TOOLS);
    return tools.map((t) => ({ _id: t._id, name: t.name, category: t.category }));
  },
});

export const listAll = query({
  args: { category: v.optional(categoryValidator) },
  handler: async (ctx, { category }) => {
    const me = await requireUser(ctx);
    const tools = category
      ? await ctx.db
          .query("tools")
          .withIndex("by_category", (q) => q.eq("category", category))
          .order("desc")
          .take(MAX_TOOLS)
      : await ctx.db.query("tools").order("desc").take(MAX_TOOLS);
    return await Promise.all(
      tools.map(async (t) => {
        const owner = await ctx.db.get(t.ownerId);
        return {
          _id: t._id,
          name: t.name,
          category: t.category,
          condition: t.condition,
          description: t.description,
          ownerName: owner ? firstName(owner.name) : "Former member",
          ownerTrusted: owner?.trustedLender ?? false,
          isMine: t.ownerId === me._id,
          availability: await availability(ctx, t._id),
        };
      }),
    );
  },
});

export const mine = query({
  args: {},
  handler: async (ctx) => {
    const me = await requireUser(ctx);
    const tools = await ctx.db
      .query("tools")
      .withIndex("by_owner", (q) => q.eq("ownerId", me._id))
      .order("desc")
      .collect();
    return await Promise.all(
      tools.map(async (t) => {
        const loans = await ctx.db
          .query("loans")
          .withIndex("by_tool", (q) => q.eq("toolId", t._id))
          .collect();
        return {
          _id: t._id,
          name: t.name,
          category: t.category,
          condition: t.condition,
          description: t.description,
          availability: await availability(ctx, t._id),
          pendingRequests: loans.filter((l) => l.status === "requested").length,
        };
      }),
    );
  },
});

export const create = mutation({
  args: {
    name: v.string(),
    category: categoryValidator,
    condition: conditionValidator,
    description: v.string(),
  },
  handler: async (ctx, args) => {
    const me = await requireUser(ctx);
    const { name, description } = cleanFields(args);
    return await ctx.db.insert("tools", {
      ownerId: me._id,
      name,
      category: args.category,
      condition: args.condition,
      description,
    });
  },
});

export const update = mutation({
  args: {
    toolId: v.id("tools"),
    name: v.string(),
    category: categoryValidator,
    condition: conditionValidator,
    description: v.string(),
  },
  handler: async (ctx, { toolId, ...fields }) => {
    const me = await requireUser(ctx);
    const tool = await ctx.db.get(toolId);
    if (!tool) throw new ConvexError("That listing no longer exists.");
    // Admins can remove listings but not rewrite other people's words.
    if (tool.ownerId !== me._id) throw new ConvexError("You can only edit your own listings.");
    const { name, description } = cleanFields(fields);
    await ctx.db.patch(toolId, { name, category: fields.category, condition: fields.condition, description });
  },
});

export const remove = mutation({
  args: { toolId: v.id("tools") },
  handler: async (ctx, { toolId }) => {
    const me = await requireUser(ctx);
    const tool = await ctx.db.get(toolId);
    if (!tool) throw new ConvexError("That listing no longer exists.");
    if (tool.ownerId !== me._id && me.role !== "admin") {
      throw new ConvexError("You can only remove your own listings.");
    }
    if ((await openLoans(ctx, toolId)).length > 0) {
      throw new ConvexError("This tool has an approved loan. Mark it returned before removing it.");
    }
    // Pending requests cannot be granted any more, so close them and tell the borrowers.
    const pending = await ctx.db
      .query("loans")
      .withIndex("by_tool", (q) => q.eq("toolId", toolId))
      .collect();
    for (const loan of pending.filter((l) => l.status === "requested")) {
      await ctx.db.patch(loan._id, { status: "cancelled", decidedAt: Date.now() });
      await enqueueLoanEvent(ctx, loan._id, "loan.cancelled", "borrower");
    }
    await ctx.db.delete(toolId);
  },
});
