import "reflect-metadata";
import type { Server } from "http";
import { NestFactory } from "@nestjs/core";
import { AppModule } from "./app.module";
import { configureApp } from "./bootstrap";
import { PrismaService } from "./common/prisma.service";
import { ensurePlaces } from "./master/places";

async function main() {
  const app = await NestFactory.create(AppModule, { logger: ["error", "warn"], rawBody: true, bodyParser: true });
  await configureApp(app);
  // The web server and nginx keep idle connections open and use them again, nginx for up to 60 seconds. Node closes them after 5,
  // so a request could meet a connection that was just being closed and fail. The side that reuses connections has to let go first.
  const server = app.getHttpServer() as Server;
  server.keepAliveTimeout = 65_000;
  server.headersTimeout = 66_000;
  const port = Number(process.env.PORT ?? 4000);
  await app.listen(port);
  console.log(`SampBidX API listening on http://localhost:${port}/api`);
  // The first start after an update takes in the states and cities. Nobody has to wait for it.
  ensurePlaces(app.get(PrismaService)).catch((e) => console.error("States and cities could not be loaded", e));
}
main();
