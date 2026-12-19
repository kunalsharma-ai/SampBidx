import "reflect-metadata";
import { NestFactory } from "@nestjs/core";
import { AppModule } from "../app.module";
import { AuthService } from "../auth/auth.service";
import { TEMP_PASSWORD_TTL_HOURS } from "../common/constants";

/** Server-side recovery for the Console Admin owner. Needs shell access to the server. */
async function main() {
  const app = await NestFactory.createApplicationContext(AppModule, { logger: ["error"] });
  const { email, password: pw } = await app.get(AuthService).resetOwnerPassword();
  console.log(`\nNew temporary password for ${email}: ${pw}\nIt expires in ${TEMP_PASSWORD_TTL_HOURS} hours. All existing console sessions were signed out.\n`);
  await app.close();
}
main();
