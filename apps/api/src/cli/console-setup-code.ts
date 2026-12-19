import "reflect-metadata";
import { NestFactory } from "@nestjs/core";
import { AppModule } from "../app.module";
import { ConsoleSetupService } from "../auth/console-setup.service";
import { SETUP_CODE_TTL_HOURS } from "../common/constants";

/** Prints a new one-time Console Admin setup code (cancels any earlier one). Only works while no Console Admin exists. */
async function main() {
  const app = await NestFactory.createApplicationContext(AppModule, { logger: ["error"] });
  const code = await app.get(ConsoleSetupService).issueCode();
  if (code) console.log(`\nOne-time Console Admin setup code: ${code}\nOpen /console/setup and enter it. It expires in ${SETUP_CODE_TTL_HOURS} hours.\n`);
  else console.log("\nA Console Admin already exists, so setup is closed. To recover access use: pnpm --filter @sampbidx/api owner:reset-password. To start over with a new Console Admin use: pnpm --filter @sampbidx/api console:reset\n");
  await app.close();
}
main();
