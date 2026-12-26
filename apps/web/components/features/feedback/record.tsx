"use client";
import { useEffect, useState, useSyncExternalStore } from "react";
import { CircleStop } from "lucide-react";

/** One screen recording at a time, without sound, for a limited time. It goes on while the person moves through the application. */
interface Screen { until: number | null; problem: string }
let state: Screen = { until: null, problem: "" }; let rec: MediaRecorder | null = null; const heard = new Set<() => void>(); const START = state;
const say = (x: Partial<Screen>) => { state = { ...state, ...x }; heard.forEach((f) => f()); };
export const useScreen = () => useSyncExternalStore((f) => { heard.add(f); return () => { heard.delete(f); }; }, () => state, () => START);
export const canRecord = () => typeof MediaRecorder !== "undefined" && !!navigator.mediaDevices?.getDisplayMedia;
export const stopRecording = () => { if (rec?.state === "recording") rec.stop(); };

/** done: with the file, or with null when nothing usable was recorded. Answers false when the person chose no window. */
export async function startRecording(seconds: number, maxMb: number, done: (f: File | null) => void) {
  if (rec?.state === "recording") return false; say({ problem: "" }); let stream: MediaStream;
  try { stream = await navigator.mediaDevices.getDisplayMedia({ video: { frameRate: 12 }, audio: false, preferCurrentTab: true } as DisplayMediaStreamOptions); } catch (e) { say({ problem: (e as Error).name === "NotAllowedError" ? "The recording was not started. Allow it in your browser and choose a window." : "Your browser could not start the recording." }); return false; }
  const type = ["video/webm;codecs=vp9", "video/webm", "video/mp4"].find((t) => MediaRecorder.isTypeSupported(t)), parts: Blob[] = []; const r = new MediaRecorder(stream, { mimeType: type, videoBitsPerSecond: Math.min(1_500_000, Math.floor((maxMb * 1048576 * 8 * 0.8) / seconds)) }); rec = r;
  const limit = setTimeout(stopRecording, seconds * 1000);
  r.ondataavailable = (e) => { if (e.data.size) parts.push(e.data); };
  r.onstop = () => { clearTimeout(limit); stream.getTracks().forEach((t) => t.stop()); const mp4 = r.mimeType.includes("mp4"), f = new File(parts, `screen-recording.${mp4 ? "mp4" : "webm"}`, { type: mp4 ? "video/mp4" : "video/webm" }), problem = !f.size ? "Nothing was recorded. Please try again." : f.size > maxMb * 1048576 ? `The recording is larger than ${maxMb} MB. Record a shorter part.` : ""; say({ until: null, problem }); done(problem ? null : f); };
  stream.getVideoTracks()[0]?.addEventListener("ended", stopRecording); r.start(1000); say({ until: Date.now() + seconds * 1000 }); return true;
}

/** Always in sight while the screen is recorded. */
export function RecordingBar() {
  const { until } = useScreen(); const [now, setNow] = useState(0); useEffect(() => { if (!until) return; setNow(Date.now()); const t = setInterval(() => setNow(Date.now()), 500); return () => clearInterval(t); }, [until]);
  useEffect(() => stopRecording, []);
  if (!until) return null; const left = Math.max(0, Math.ceil((until - (now || Date.now())) / 1000));
  return <div className="fb pointer-events-none fixed inset-x-0 top-20 z-50 flex justify-center px-4"><button type="button" onClick={stopRecording} className="pointer-events-auto flex items-center gap-2 rounded-full bg-[#b91c1c] px-5 py-2.5 text-sm font-bold text-[#fff] shadow-xl ring-4 ring-[#b91c1c]/25"><CircleStop aria-hidden className="size-5" /><span>{`Stop recording (${left} s)`}</span></button></div>;
}
