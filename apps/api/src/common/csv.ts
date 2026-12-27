import type { Response } from "express";
import { safeCell } from "./table";

const line = (row: unknown[]) => row.map((v) => `"${safeCell(v).replace(/"/g, '""')}"`).join(",") + "\r\n";

/** Sends a CSV file page by page, so that a long history does not have to fit in memory. */
export async function sendCsv(res: Response, name: string, head: string[], pages: AsyncIterable<unknown[][]>) {
  res.setHeader("Content-Type", "text/csv; charset=utf-8");
  res.setHeader("Content-Disposition", `attachment; filename="${name}"`);
  res.setHeader("Cache-Control", "no-store");
  res.write("\ufeff" + line(head));
  for await (const rows of pages) res.write(rows.map(line).join(""));
  res.end();
}
