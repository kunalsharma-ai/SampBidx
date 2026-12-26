import "reflect-metadata";
import { NestFactory } from "@nestjs/core";
import { AppModule } from "./app.module";
import { configureApp } from "./bootstrap";
import { PrismaService } from "./common/prisma.service";
import { ensurePlaces } from "./master/places";

async function main() {
  const app = await NestFactory.create(AppModule, { logger: ["error", "warn"], rawBody: true, bodyParser: true });
  await configureApp(app);
  const port = Number(process.env.PORT ?? 4000);
  await app.listen(port);
  console.log(`SampBidX API listening on http://localhost:${port}/api`);
  // The first start after an update takes in the states and cities. Nobody has to wait for it.
  ensurePlaces(app.get(PrismaService)).catch((e) => console.error("States and cities could not be loaded", e));
}
main();
