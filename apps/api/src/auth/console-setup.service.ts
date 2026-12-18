import { BadRequestException, GoneException, Injectable, UnauthorizedException } from "@nestjs/common";
import { timingSafeEqual } from "crypto";
import { passwordProblems } from "@sampbidx/core";
import { PrismaService } from "../common/prisma.service";
import { AuditService } from "../common/audit.service";
import { hashPassword } from "../common/users";
import { keyedHash, setupCode } from "../common/crypto";
import { SETUP_CODE_MAX_ATTEMPTS, SETUP_CODE_TTL_HOURS, SUPER_CONSOLE_LOGINS } from "../common/constants";
import { AuthService } from "./auth.service";

const normalise = (c: string) => c.trim().toUpperCase().replace(/[\s-]+/g, "").replace(/^SETUP/, "");
const NEW_CODE_HINT = "Restart the API, or run `pnpm --filter @sampbidx/api console:setup-code` on the server, to get a new setup code.";

/**
 * First-run Console Admin setup.
 * While no Console Admin exists the API stores a keyed hash of a one-time setup code and prints the code in its log.
 * The person who runs the server opens /console/setup, enters that code with their name, email and password, and the
 * API creates the Console Admin and signs them straight in. Two-step verification is optional, in My Security.
 * Once a Console Admin exists, setup is closed for good.
 */
@Injectable()
export class ConsoleSetupService {
  constructor(private prisma: PrismaService, private audit: AuditService, private auth: AuthService) {}

  async consoleAdminExists() {
    return (await this.prisma.user.count({ where: { isPlatform: true } })) > 0;
  }

  /** Issues a fresh one-time setup code when no Console Admin exists. Any earlier code stops working. */
  async issueCode(): Promise<string | null> {
    await this.prisma.systemState.upsert({ where: { id: 1 }, create: { id: 1 }, update: {} });
    if (await this.consoleAdminExists()) return null;
    const code = setupCode();
    await this.prisma.systemState.update({
      where: { id: 1 },
      data: { setupCodeHash: keyedHash(`console-setup:${normalise(code)}`), setupCodeExpiresAt: new Date(Date.now() + SETUP_CODE_TTL_HOURS * 3600_000), setupCodeAttempts: 0, setupCodeUsedAt: null },
    });
    await this.audit.log(null, "platform.setup_code_issued", { tenantId: null, details: { expiresInHours: SETUP_CODE_TTL_HOURS } });
    return code;
  }

  async status() {
    const required = !(await this.consoleAdminExists());
    return { required, ...(required ? { consoleEmails: [...SUPER_CONSOLE_LOGINS] } : {}) };
  }

  async complete(input: { code: string; name: string; email: string; password: string }, ip?: string, userAgent?: string) {
    if (await this.consoleAdminExists()) throw new GoneException("Setup is already complete. Sign in at the Console sign-in page.");
    const state = await this.prisma.systemState.findUnique({ where: { id: 1 } });
    const codeErr = (m: string) => new UnauthorizedException({ message: m, fields: [{ path: "code", message: m }] });
    if (!state?.setupCodeHash || state.setupCodeUsedAt || !state.setupCodeExpiresAt || state.setupCodeExpiresAt < new Date()) throw codeErr(`This setup code has expired. ${NEW_CODE_HINT}`);
    if (state.setupCodeAttempts >= SETUP_CODE_MAX_ATTEMPTS) throw codeErr(`Too many wrong setup codes. ${NEW_CODE_HINT}`);

    const given = Buffer.from(keyedHash(`console-setup:${normalise(input.code)}`), "hex");
    const stored = Buffer.from(state.setupCodeHash, "hex");
    if (given.length !== stored.length || !timingSafeEqual(given, stored)) {
      const attempts = state.setupCodeAttempts + 1;
      await this.prisma.systemState.update({ where: { id: 1 }, data: { setupCodeAttempts: attempts } });
      await this.audit.log(null, "platform.setup_code_failed", { tenantId: null, ip, details: { attempts } });
      const left = SETUP_CODE_MAX_ATTEMPTS - attempts;
      throw codeErr(left > 0 ? `That setup code is not correct. ${left} ${left === 1 ? "try" : "tries"} left.` : `Too many wrong setup codes. ${NEW_CODE_HINT}`);
    }

    const email = input.email.trim().toLowerCase();
    const name = input.name.trim();
    if (!(SUPER_CONSOLE_LOGINS as readonly string[]).includes(email)) {
      throw new BadRequestException({ message: "This email is not authorised for the Console Admin", fields: [{ path: "email", message: `Use ${SUPER_CONSOLE_LOGINS.join(" or ")}` }] });
    }
    const problems = passwordProblems(input.password, undefined, [email.split("@")[0], ...name.split(/\s+/)]);
    if (problems.length) throw new BadRequestException({ message: "Please choose a stronger password", fields: problems.map((m) => ({ path: "password", message: m })) });

    const passwordHash = await hashPassword(input.password);
    const user = await this.prisma.$transaction(async (tx) => {
      // Re-checked inside the transaction so two people submitting at once cannot both become Console Admin.
      if ((await tx.user.count({ where: { isPlatform: true } })) > 0) throw new GoneException("Setup is already complete. Sign in at the Console sign-in page.");
      const used = await tx.systemState.updateMany({ where: { id: 1, setupCodeHash: state.setupCodeHash, setupCodeUsedAt: null }, data: { setupCodeUsedAt: new Date(), setupCodeHash: null } });
      if (used.count !== 1) throw codeErr(`This setup code has already been used. ${NEW_CODE_HINT}`);
      return tx.user.create({
        data: { email, name, isPlatform: true, platformRole: "OWNER", passwordHash, mustChangePassword: false, passwordChangedAt: new Date(), emailVerifiedAt: new Date() },
      });
    });
    await this.audit.log({ id: user.id, email: user.email, tenantId: null }, "platform.console_admin_created", { tenantId: null, ip, entityType: "user", entityId: user.id, details: { via: "setup_page" } });
    await this.prisma.systemState.update({ where: { id: 1 }, data: { setupCompleted: true, setupAt: new Date() } });
    await this.audit.log({ id: user.id, email: user.email, tenantId: null }, "platform.setup_completed", { tenantId: null });
    return this.auth.issueSession(user, { method: "PASSWORD", remember: false, ip, userAgent, console: true });
  }
}
