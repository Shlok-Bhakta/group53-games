import { defineTable } from "convex/server";
import { v } from "convex/values";

export const evalFields = {
  ply: v.number(),
  cp: v.optional(v.number()),
  mate: v.optional(v.number()),
  best: v.optional(v.string()),
  pv: v.optional(v.array(v.string())),
  end: v.optional(v.union(v.literal("w"), v.literal("b"), v.literal("draw"))),
  second: v.optional(v.object({ cp: v.optional(v.number()), mate: v.optional(v.number()) })),
};

export const chessTables = {
  rtCommands: defineTable({
    matchId: v.id("matches"),
    tick: v.number(),
    color: v.string(),
    pieceId: v.number(),
    toX: v.number(),
    toY: v.number(),
    kind: v.optional(v.union(v.literal("move"), v.literal("cancel"), v.literal("resign"))),
  }).index("by_match_tick", ["matchId", "tick"]),
  rtSnapshots: defineTable({ matchId: v.id("matches"), state: v.any() }).index("by_match", ["matchId"]),
  chessReviews: defineTable({
    matchId: v.id("matches"),
    status: v.union(v.literal("running"), v.literal("done"), v.literal("failed")),
    depth: v.number(),
    startedAt: v.number(),
    finishedAt: v.optional(v.number()),
    error: v.optional(v.string()),
  }).index("by_match", ["matchId"]),
  chessEvals: defineTable({ matchId: v.id("matches"), ...evalFields }).index("by_match_ply", ["matchId", "ply"]),
};
