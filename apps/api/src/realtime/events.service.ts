import { Injectable } from "@nestjs/common";
import { Subject, Observable, filter, map, merge, interval } from "rxjs";

export interface RealtimeEvent { userId: string; type: string; data: unknown }

/**
 * In-process event bus behind the server-sent events stream.
 * One API instance is assumed; with several instances put Redis pub/sub behind publish().
 */
@Injectable()
export class EventsService {
  private bus = new Subject<RealtimeEvent>();
  /** userId -> number of open streams */
  private online = new Map<string, number>();

  publish(userIds: string[] | string, type: string, data: unknown) {
    for (const userId of Array.isArray(userIds) ? userIds : [userIds]) this.bus.next({ userId, type, data });
  }

  stream(userId: string, onOpen: () => void, onClose: () => void): Observable<{ type: string; data: string }> {
    return new Observable((sub) => {
      this.online.set(userId, (this.online.get(userId) ?? 0) + 1);
      onOpen();
      const s = merge(
        this.bus.pipe(filter((e) => e.userId === userId), map((e) => ({ type: e.type, data: JSON.stringify(e.data) }))),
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
