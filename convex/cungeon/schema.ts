import { defineTable } from "convex/server";
import { v } from "convex/values";

export const cungeonTables = {
  cungeonFloors: defineTable({ key: v.string(), seed: v.number(), n: v.number(), at: v.number() }).index("by_key", ["key"]),
  cungeonEnemies: defineTable({ floorId: v.id("cungeonFloors"), kind: v.string(), x: v.number(), y: v.number(), hp: v.number() }).index(
    "by_floor",
    ["floorId"],
  ),
  cungeonChests: defineTable({
    floorId: v.id("cungeonFloors"),
    x: v.number(),
    y: v.number(),
    openedBy: v.optional(v.id("users")),
  }).index("by_floor", ["floorId"]),
  cungeonPiles: defineTable({ floorId: v.id("cungeonFloors"), x: v.number(), y: v.number(), gold: v.number() }).index("by_floor", [
    "floorId",
  ]),
  cungeonPlayers: defineTable({
    userId: v.id("users"),
    floorId: v.id("cungeonFloors"),
    x: v.number(),
    y: v.number(),
    path: v.array(v.number()),
    moves: v.number(),
    back: v.optional(v.object({ x: v.number(), y: v.number() })),
    hp: v.number(),
    maxHp: v.number(),
    dice: v.array(v.number()),
    luck: v.number(),
    greed: v.number(),
    edge: v.number(),
    gold: v.number(),
    banked: v.number(),
    best: v.number(),
    seen: v.array(v.number()),
    fighting: v.optional(v.id("cungeonEnemies")),
    offer: v.optional(v.array(v.string())),
    at: v.number(),
  })
    .index("by_user", ["userId"])
    .index("by_floor", ["floorId"]),
  cungeonEvents: defineTable({
    floorId: v.id("cungeonFloors"),
    userId: v.id("users"),
    kind: v.string(),
    text: v.string(),
    x: v.number(),
    y: v.number(),
    mine: v.optional(v.array(v.number())),
    theirs: v.optional(v.array(v.number())),
    amount: v.optional(v.number()),
  }).index("by_floor", ["floorId"]),
};
