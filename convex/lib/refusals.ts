import { ConvexError } from "convex/values";
import { mutation as plain } from "../_generated/server";

type Handler = (...args: unknown[]) => unknown;

// platform: production Convex swaps every error's message for "Server Error" unless it's a ConvexError.
const refusing =
  (handler: Handler): Handler =>
  async (...args) => {
    try {
      return await handler(...args);
    } catch (err) {
      if (err instanceof Error && err.constructor === Error) throw new ConvexError(err.message);
      throw err;
    }
  };

export const mutation = ((definition: { handler: Handler }) =>
  plain({ ...definition, handler: refusing(definition.handler) })) as typeof plain;
