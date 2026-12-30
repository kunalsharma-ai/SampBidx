"use client";
import { Camera } from "lucide-react";
import { openCapture } from "./Capture";
/** Capture & Record in the command palette */
export function CaptureCommand({ q, onPick }: { q: string; onPick: () => void }) {
  if (!"capture & record screenshot screen recording snip".includes(q.trim().toLowerCase())) return null;
  return <div className="border-b p-2"><button type="button" onClick={() => { onPick(); setTimeout(openCapture, 60); }} className="flex w-full items-center gap-3 rounded-lg px-3 py-2 text-start text-sm hover:bg-(--surface-2)"><span aria-hidden className="grid size-7 place-items-center rounded-full bg-[linear-gradient(140deg,#0e7490,#1d4ed8_50%,#6d28d9)] text-white"><Camera className="size-4" /></span><span className="flex-1 font-semibold">Capture & Record</span></button></div>;
}
