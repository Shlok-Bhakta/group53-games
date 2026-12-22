import { ConvexError } from "convex/values";
import { expect, test } from "vitest";
import { errorText } from "@/lib/errors";

test("a refusal shows its own words, and anything else on production stays generic", () => {
  expect(errorText(new ConvexError("It's not your turn."))).toBe("It's not your turn.");
  expect(errorText(new Error("[CONVEX M(uno:play)] [Request ID: 1] Server Error"))).toBe("The server hiccuped. Try again in a second.");
  expect(errorText(new Error("[CONVEX M(uno:play)] [Request ID: 1] Server Error\nUncaught Error: Not your card.\n  at x"))).toBe(
    "Not your card.",
  );
});
