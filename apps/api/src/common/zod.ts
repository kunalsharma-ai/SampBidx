import { BadRequestException } from "@nestjs/common";
import { z, ZodType } from "zod";

export function parse<T extends ZodType>(schema: T, data: unknown): z.infer<T> {
  const r = schema.safeParse(data);
  if (!r.success) {
    throw new BadRequestException({
      message: "Please check the highlighted fields",
      fields: r.error.issues.map((i) => ({ path: i.path.join("."), message: i.message })),
    });
  }
  return r.data;
}
/** Checks a partial change and returns only what was sent. Defaults of the full schema must not overwrite fields nobody touched. */
export function parseChanges<T extends ZodType>(schema: T, data: unknown): Partial<z.infer<T>> {
  const keys = new Set(Object.keys((data ?? {}) as object));
  return Object.fromEntries(Object.entries(parse(schema, data) as object).filter(([k]) => keys.has(k))) as Partial<z.infer<T>>;
}
/** Bids are never dated back. A day of room, because the server does not know the time zone of the person; the form itself is exact. */
export function notBackdated(d: Date | null | undefined, what: string) {
  if (d && +d < Date.now() - 86400_000) throw new BadRequestException({ message: `${what} cannot be in the past`, fields: [{ path: "date", message: "In the past" }] });
}
export { z };
