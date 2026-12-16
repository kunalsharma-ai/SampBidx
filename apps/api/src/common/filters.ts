import { ArgumentsHost, Catch, ExceptionFilter, HttpException, HttpStatus, Logger } from "@nestjs/common";
import { Prisma } from "@prisma/client";
import { PricingError, FormulaError } from "@sampbidx/core";

/** Turns errors into clear messages and never leaks stack traces or SQL to the browser. */
@Catch()
export class AllExceptionsFilter implements ExceptionFilter {
  private log = new Logger("Errors");
  catch(err: unknown, host: ArgumentsHost) {
    const res = host.switchToHttp().getResponse();
    if (err instanceof HttpException) {
      const body = err.getResponse();
      return res.status(err.getStatus()).json(typeof body === "string" ? { message: body } : body);
    }
    if (err instanceof PricingError || err instanceof FormulaError) return res.status(400).json({ message: err.message });
    if (err instanceof Prisma.PrismaClientKnownRequestError) {
      if (err.code === "P2002") return res.status(409).json({ message: "A record with these details already exists" });
      if (err.code === "P2025") return res.status(404).json({ message: "Record not found" });
    }
    this.log.error(err instanceof Error ? err.stack : String(err));
    return res.status(HttpStatus.INTERNAL_SERVER_ERROR).json({ message: "Something went wrong. The error has been logged." });
  }
}
