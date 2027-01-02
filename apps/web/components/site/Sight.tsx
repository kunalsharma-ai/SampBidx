"use client";
import { useState } from "react";
import { EyeOff } from "lucide-react";

const WHO = ["With price rights", "Without price rights", "The client", "A vendor"] as const;
/** What stands on the sheet, and who of the four receives it. The same rules as docs/PERMISSIONS.md and docs/EXTERNAL-WORKSPACES.md. */
const ROWS: [string, string, (boolean | string)[]][] = [
  ["Specification", "1,000 interviews, 15 minutes", [true, true, true, true]], ["Client", "Northwind Foods", [true, true, true, false]], ["Vendor offers", "Two vendors, compared", [true, true, false, "Their own offer only"]],
  ["Purchase cost", "USD 6,000", [true, false, false, false]], ["Margin", "25%", [true, false, false, false]], ["Price for the client", "USD 8,000", [true, true, true, false]],
];
const SAYS = ["A person with the rights for costs and margins sees the whole calculation.", "A colleague without these rights can work on the same bid. Cost and margin are left out on the server.", "A client reads the released quotation. It is a copy that was made without vendors, costs and margins.", "A vendor sees what to price and their own offer. Your client and the other vendors stay unnamed."];

/** One quotation as four people receive it: a line that is not for them turns over. */
export function Sight() {
  const [at, setAt] = useState(0);
  return <div className="s-sight">
    <div><div className="who" role="group" aria-label="Who is looking">{WHO.map((w, n) => <button key={w} type="button" aria-pressed={at === n} onClick={() => setAt(n)}>{w}</button>)}</div><p aria-live="polite">{SAYS[at]}</p></div>
    <dl>{ROWS.map(([name, value, sees], n) => { const on = sees[at]; return <div key={name} className={on ? "" : "shut"} style={{ ["--n" as string]: n }}><dt>{name}</dt><dd><span className="see" aria-hidden={!on}>{typeof on === "string" ? on : value}</span><span className="not" aria-hidden={!!on}><EyeOff aria-hidden />Not sent</span></dd></div>; })}</dl>
  </div>;
}
