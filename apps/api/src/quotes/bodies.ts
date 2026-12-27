import { z } from "../common/zod";

const mode = z.enum(["off", "optional", "required"]);
export const formBody = z.object({ fields: z.record(z.string().max(40), mode), ways: z.array(z.enum(["COUNTRY", "LINES", "TOTAL"])).min(1, "Allow at least one way to give a price"), documents: mode });
export const reminderBody = z.object({ on: z.boolean(), steps: z.array(z.discriminatedUnion("kind", [z.object({ kind: z.literal("AFTER"), days: z.number().int().min(1).max(60) }), z.object({ kind: z.literal("BEFORE"), hours: z.number().int().min(1).max(336) })])).max(8), expiry: z.boolean() });
