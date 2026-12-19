import "reflect-metadata";
import { NestFactory } from "@nestjs/core";
import { AppModule } from "../app.module";
import { ConsoleSetupService } from "../auth/console-setup.service";
import { SETUP_CODE_TTL_HOURS } from "../common/constants";

/**
 * Fresh start for the Console Admin. Needs shell access to the server.
 *   node dist/cli/console-reset.js --yes
 * Removes every Console Admin account (and its sessions, sign-in codes and Console sign-in history), reopens
 * /console/setup and prints a new one-time setup code. Client workspaces and their data are not touched.
 */
async function main() {
  if (!process.argv.includes("--yes")) {
    console.error("\nThis removes every Console Admin account and reopens /console/setup.\nClient workspaces and their data are not touched.\nRun again with --yes to continue:  node dist/cli/console-reset.js --yes\n");
    process.exit(2);
  }
  const app = await NestFactory.createApplicationContext(AppModule, { logger: ["error"] });
  const { removed, code } = await app.get(ConsoleSetupService).resetConsole("cli");
  console.log(`\nRemoved ${removed.length} Console Admin account(s)${removed.length ? `: ${removed.join(", ")}` : ""}.`);
  console.log(`Console setup is open again.\n\n  One-time setup code: ${code}\n\nOpen /console/setup, enter the code with your own email, full name and password, then sign in with that email at /console/login.\nThe code expires in ${SETUP_CODE_TTL_HOURS} hours.\n`);
  await app.close();
}
main().catch((e) => { console.error(e instanceof Error ? e.message : e); process.exit(1); });
