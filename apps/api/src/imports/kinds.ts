import type { Prisma } from "@prisma/client";
import type { ImportChoice, ImportField, ImportMode, ImportState } from "@sampbidx/core";
import type { AuthUser } from "../common/context";

export interface RowResult { row: number; name: string; detail: string; state: ImportState; notes: string[]; /** Fields the notes are about */ bad: string[]; match?: { id: string | null; code: string; name: string; reason: string }; sameAsRow?: number }
export interface FileRow { row: number; cells: string[] }
/** Values of a file that Master Data does not have yet */
export type NewValues = Map<string, Map<string, string>>;
export interface PlanInput {
  tx: Prisma.TransactionClient; u: AuthUser; tenantId: string; fileName: string; list?: string; fields: ImportField[]; rows: FileRow[]; mapping: Record<string, number>;
  existing: ImportMode; rules: Set<string>; decisions: Record<string, ImportChoice | undefined>;
  /** One spelling for values of Master Data; unknown ones are remembered and stay as they are */
  spell: (list: string, v: string) => string;
}
export interface Plan {
  results: RowResult[]; added: number; updated: number; contacts: number;
  /** Writes everything. `step` reports the number of rows written so far. */
  save(tx: Prisma.TransactionClient, step: (rows: number) => Promise<void>): Promise<void>;
  /** After the transaction was committed */
  after?(): Promise<void>;
}
export interface ImportAdapter {
  /** Waits for others who write the same kind of record. Called first in the transaction. */
  lock(tx: Prisma.TransactionClient, tenantId: string): Promise<unknown>;
  plan(i: PlanInput): Promise<Plan>;
}
/** Splits large lists, so one statement never carries thousands of rows with all their fields. */
export function* portions<T>(list: T[], size = 500) { for (let i = 0; i < list.length; i += size) yield list.slice(i, i + size); }
