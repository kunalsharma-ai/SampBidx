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
export { z };
