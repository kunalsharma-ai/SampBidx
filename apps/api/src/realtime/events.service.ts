import { Injectable, Logger, OnModuleDestroy, OnModuleInit } from "@nestjs/common";
import { randomUUID } from "crypto";
import { Client } from "pg";
import { pgUrl } from "../backup/backup";
import { Subject, Observable, filter, map, merge, interval } from "rxjs";

/** For one person, or for everyone who follows a topic (such as the live status of an organisation). */
export interface RealtimeEvent { userId?: string; topic?: string; type: string; data: unknown }

/**
 * Event bus behind the server-sent events stream.
 * One instance: in-process. Several instances: set REALTIME_BUS=postgres and events are shared through
 * PostgreSQL LISTEN/NOTIFY, so a notification raised on one instance reaches a person connected to another.
 */
@Injectable()
export class EventsService implements OnModuleInit, OnModuleDestroy {
  private log = new Logger("Events");
  private bus = new Subject<RealtimeEvent>();
  /** userId -> number of open streams */
  private online = new Map<string, number>();
  private pg: Client | null = null;
  private readonly instance = randomUUID();
  private static CHANNEL = "sampbidx_events";

  async onModuleInit() {
    if (process.env.REALTIME_BUS !== "postgres") return;
    this.pg = new Client({ connectionString: pgUrl() });
    this.pg.on("error", (e) => this.log.warn(`Realtime bus: ${e.message}`));
    this.pg.on("notification", (m) => {
      try {
        const e = JSON.parse(m.payload ?? "{}") as RealtimeEvent & { from: string };
        if (e.from !== this.instance) this.bus.next({ userId: e.userId, topic: e.topic, type: e.type, data: e.data });
      } catch { /* ignore malformed */ }
    });
    await this.pg.connect();
    await this.pg.query(`LISTEN ${EventsService.CHANNEL}`);
    this.log.log("Realtime events shared through PostgreSQL");
  }
  async onModuleDestroy() { await this.pg?.end().catch(() => undefined); }

  publish(userIds: string[] | string, type: string, data: unknown) {
    for (const userId of Array.isArray(userIds) ? userIds : [userIds]) {
      this.bus.next({ userId, type, data });
      if (this.pg) {
        const payload = JSON.stringify({ from: this.instance, userId, type, data });
        // NOTIFY payloads are limited to 8000 bytes; larger events are sent as a "refresh" hint.
        const safe = payload.length < 7900 ? payload : JSON.stringify({ from: this.instance, userId, type: "refresh", data: { type } });
        this.pg.query("SELECT pg_notify($1, $2)", [EventsService.CHANNEL, safe]).catch((e) => this.log.warn(String(e)));
      }
    }
  }

  /** One event for everyone who follows the topic, however many they are. */
  broadcast(topic: string, type: string, data: unknown) {
    this.bus.next({ topic, type, data });
    this.pg?.query("SELECT pg_notify($1, $2)", [EventsService.CHANNEL, JSON.stringify({ from: this.instance, topic, type, data })]).catch((e) => this.log.warn(String(e)));
  }

  /** @param follow the topic this person may follow, asked again whenever their access changes */
  stream(userId: string, onOpen: () => void, onClose: () => void, follow?: () => Promise<string | null>): Observable<{ type: string; data: string }> {
    return new Observable((sub) => {
      this.online.set(userId, (this.online.get(userId) ?? 0) + 1);
      onOpen();
      let topic: string | null = null;
      const check = () => { follow?.().then((t) => { topic = t; }, () => { topic = null; }); };
      check();
      const s = merge(
        this.bus.pipe(filter((e) => { if (e.userId === userId && e.type === "access") check(); return e.userId ? e.userId === userId : !!topic && e.topic === topic; }), map((e) => ({ type: e.type, data: JSON.stringify(e.data) }))),
        interval(25_000).pipe(map(() => ({ type: "ping", data: "{}" }))),
      ).subscribe(sub);
      return () => {
        s.unsubscribe();
        const n = (this.online.get(userId) ?? 1) - 1;
        if (n <= 0) this.online.delete(userId); else this.online.set(userId, n);
        onClose();
      };
    });
  }

  isOnline(userId: string) {
    return this.online.has(userId);
  }
}
