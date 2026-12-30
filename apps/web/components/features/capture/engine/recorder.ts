import { useSyncExternalStore } from "react";
import type { CaptureSettings, TimeNote } from "@sampbidx/core";
import { askScreen, eachFrame, processorOf, stopAll, type Source } from "./screen";
import { keep, keepChunk, type Kept } from "./keep";
import { finished } from "./video";

/** One recording at a time. It lives outside the page, so it goes on while the person moves through the application. */
export interface RecordPlan {
  source: Source; /** Part of the picture, from 0 to 1 */ area: { x: number; y: number; w: number; h: number } | null; mic: string | null; system: boolean; camera: string | null; corner: "tl" | "tr" | "bl" | "br";
  quality: CaptureSettings["quality"]; fps: number; countdown: number; clicks: boolean; maxMinutes: number; name: string; user: string;
}
export type Phase = "idle" | "asking" | "area" | "countdown" | "recording" | "paused" | "finishing";
export interface RecordState { phase: Phase; plan: RecordPlan | null; count: number; /** Milliseconds recorded before the last pause, and since when it runs */ done: number; since: number; bytes: number; mic: boolean; hasMic: boolean; system: boolean; camera: MediaStream | null; notes: TimeNote[]; still: HTMLCanvasElement | null; note: string }
const START: RecordState = { phase: "idle", plan: null, count: 0, done: 0, since: 0, bytes: 0, mic: false, hasMic: false, system: false, camera: null, notes: [], still: null, note: "" };
let state = START; const heard = new Set<() => void>(); const say = (x: Partial<RecordState>) => { state = { ...state, ...x }; heard.forEach((f) => f()); };
export const useRecorder = () => useSyncExternalStore((f) => { heard.add(f); return () => { heard.delete(f); }; }, () => state, () => START);
export const recorderState = () => state;
export const secondsNow = () => (state.done + (state.since ? performance.now() - state.since : 0)) / 1000;
export interface Recorded { blob: Blob; name: string; seconds: number; w: number; h: number; notes: TimeNote[]; id: string }

let run: { screen: MediaStream; extra: MediaStream[]; rec: MediaRecorder | null; ends: (() => void)[]; micGain: GainNode | null; id: string; thrown: boolean; again: boolean; tick?: ReturnType<typeof setInterval> } | null = null; let deliver: (r: Recorded) => void = () => undefined; let answer: ((a: RecordPlan["area"]) => void) | null = null;
export const onRecorded = (f: typeof deliver) => { deliver = f; };

const TYPES = ["video/mp4;codecs=avc1.640033,mp4a.40.2", "video/mp4;codecs=avc1.4d0033,mp4a.40.2", "video/webm;codecs=vp9,opus", "video/webm;codecs=vp8,opus", "video/webm", "video/mp4"];
export const canRecordScreen = () => typeof MediaRecorder !== "undefined" && !!navigator.mediaDevices?.getDisplayMedia;
const micProblem = (e: unknown, what: string) => ((e as Error).name === "NotFoundError" ? `No ${what} was found.` : (e as Error).name === "NotAllowedError" ? `The ${what} is not allowed. Allow it in the address bar of the browser.` : `The ${what} could not be started. Another program may be using it.`);

export async function devices(kind: "audioinput" | "videoinput"): Promise<{ id: string; label: string }[]> {
  const all = await navigator.mediaDevices?.enumerateDevices().catch(() => []); return (all ?? []).filter((d) => d.kind === kind && d.deviceId && d.deviceId !== "communications").map((d, i) => ({ id: d.deviceId, label: d.label || `${kind === "audioinput" ? "Microphone" : "Camera"} ${i + 1}` }));
}
/** Asks for the microphone or camera once, so that the browser tells the names of all of them. */
export async function allow(kind: "audioinput" | "videoinput") { try { stopAll(await navigator.mediaDevices.getUserMedia(kind === "audioinput" ? { audio: true } : { video: true })); } catch (e) { throw new Error(micProblem(e, kind === "audioinput" ? "microphone" : "camera")); } }

/** pickArea: the person marks a part of what is shared, after choosing it. */
export async function startRecording(plan: RecordPlan, pickArea = false): Promise<void> {
  if (state.phase !== "idle") throw new Error("A recording is already running."); say({ ...START, phase: "asking", plan }); const extra: MediaStream[] = []; let screen: MediaStream | null = null;
  try {
    // The screen comes first: browsers want that question directly after the click
    screen = await askScreen(plan.source, { sound: plan.system, fps: plan.fps }); let mic: MediaStream | null = null, camera: MediaStream | null = null; const notes: string[] = [];
    if (plan.mic !== null) { try { mic = await navigator.mediaDevices.getUserMedia({ audio: { deviceId: plan.mic ? { exact: plan.mic } : undefined, echoCancellation: true, noiseSuppression: true, autoGainControl: true } }); extra.push(mic); } catch (e) { throw new Error(micProblem(e, "microphone")); } }
    if (plan.camera !== null) { try { camera = await navigator.mediaDevices.getUserMedia({ video: { deviceId: plan.camera ? { exact: plan.camera } : undefined, width: { ideal: 640 }, height: { ideal: 480 } } }); extra.push(camera); } catch (e) { throw new Error(micProblem(e, "camera")); } }
    if (plan.system && !screen.getAudioTracks().length) notes.push("The shared source has no sound. Choose a browser tab, or the entire screen on Windows, and switch on the sound in the browser window.");
    run = { screen, extra, rec: null, ends: [], micGain: null, id: crypto.randomUUID(), thrown: false, again: false }; const mine = run, track = screen.getVideoTracks()[0]; track.addEventListener("ended", () => { if (run !== mine) return; if (mine.rec) stopRecording(); else cancelRecording(); });
    say({ camera, hasMic: !!mic, mic: !!mic, system: screen.getAudioTracks().length > 0, note: notes.join(" ") });
    if (pickArea) { const { still } = await import("./screen"); const s = await still(screen); if (run !== mine) return; say({ phase: "area", still: s }); const a = await new Promise<RecordPlan["area"]>((ok) => { answer = ok; }); if (run !== mine) return; if (!a) return cancelRecording(); say({ still: null, plan: { ...plan, area: a } }); }
    await begin(mine);
  } catch (e) { stopAll(screen); extra.forEach(stopAll); run = null; say(START); throw e; }
}
export const areaPicked = (a: RecordPlan["area"]) => { const f = answer; answer = null; f?.(a); };

async function begin(mine: NonNullable<typeof run>) {
  const plan = state.plan!; for (let n = plan.countdown; n > 0; n--) { say({ phase: "countdown", count: n }); await new Promise((r) => setTimeout(r, 1000)); if (run !== mine) return; }
  // The number must be gone before the first picture
  say({ phase: "countdown", count: 0 }); await new Promise((r) => setTimeout(r, 250)); if (run !== mine) return;
  mine.id = crypto.randomUUID(); mine.thrown = mine.again = false; const pic = await picture(mine, plan); if (run !== mine) { pic.end(); return; } mine.ends.push(pic.end); const out = new MediaStream([pic.track]);
  const system = mine.screen.getAudioTracks()[0], mic = mine.extra.map((s) => s.getAudioTracks()[0]).find(Boolean);
  if (system || mic) { const a = new AudioContext(), to = a.createMediaStreamDestination(); void a.resume(); if (system) a.createMediaStreamSource(new MediaStream([system])).connect(to); if (mic) { const g = a.createGain(); g.gain.value = state.mic ? 1 : 0; a.createMediaStreamSource(new MediaStream([mic])).connect(g).connect(to); mine.micGain = g; } out.addTrack(to.stream.getAudioTracks()[0]); mine.ends.push(() => void a.close()); }
  const type = TYPES.find((t) => MediaRecorder.isTypeSupported(t)), rec = new MediaRecorder(out, { mimeType: type, videoBitsPerSecond: Math.round(Math.min(18e6, Math.max(1.2e6, pic.w * pic.h * (plan.fps > 30 ? 1.8 : 1.2)))), audioBitsPerSecond: 128_000 }), parts: Blob[] = []; mine.rec = rec; let n = 0, bytes = 0;
  const info = (done: boolean): Kept => ({ id: mine.id, user: plan.user, at: Date.now(), kind: "VIDEO", name: plan.name, mime: rec.mimeType.split(";")[0] || "video/webm", w: pic.w, h: pic.h, seconds: secondsNow(), notes: state.notes, words: "", done }); void keep(info(false));
  rec.ondataavailable = (e) => { if (!e.data.size) return; parts.push(e.data); bytes += e.data.size; void keepChunk(mine.id, n++, e.data); say({ bytes }); };
  rec.onstop = async () => {
    const seconds = secondsNow(), notes = state.notes, id = mine.id; clearInterval(mine.tick); mine.ends.splice(0).forEach((f) => f()); mine.rec = null; const { forget } = await import("./keep");
    if (mine.again && !mine.thrown && mine.screen.active) { void forget(id); say({ done: 0, since: 0, bytes: 0, notes: [] }); void begin(mine); return; }
    stopAll(mine.screen); mine.extra.forEach(stopAll); run = null; if (mine.thrown || !bytes) { void forget(id); say(START); return; }
    say({ phase: "finishing", since: 0, done: seconds * 1000, camera: null }); void keep({ ...info(true), seconds, notes }); const blob = await finished(new Blob(parts, { type: rec.mimeType.split(";")[0] })); say(START); deliver({ blob, name: plan.name, seconds, w: pic.w, h: pic.h, notes, id });
  };
  rec.onerror = () => stopRecording(); rec.start(1000); say({ phase: "recording", since: performance.now(), done: 0, count: 0, bytes: 0, notes: [] });
  mine.tick = setInterval(() => { if (secondsNow() >= plan.maxMinutes * 60) stopRecording(); }, 500);
}

/** What is recorded: the shared picture, its marked part, the camera in a corner, in the chosen size. */
async function picture(mine: NonNullable<typeof run>, plan: RecordPlan): Promise<{ track: MediaStreamTrack; w: number; h: number; end: () => void }> {
  const track = mine.screen.getVideoTracks()[0], set = track.getSettings(), cam = plan.source !== "this" ? mine.extra.find((s) => s.getVideoTracks().length) ?? null : null;
  let sw = set.width ?? 0, sh = set.height ?? 0; if (!sw || !sh) { const { still } = await import("./screen"); const s = await still(mine.screen); sw = s.width; sh = s.height; }
  const a = plan.area ?? { x: 0, y: 0, w: 1, h: 1 }, cw = sw * a.w, ch = sh * a.h, k = Math.min(1, plan.quality / Math.min(cw, ch), (plan.quality * 16) / 9 / Math.max(cw, ch)), w = Math.max(16, Math.round((cw * k) / 2) * 2), h = Math.max(16, Math.round((ch * k) / 2) * 2);
  if (!plan.area && !cam && k === 1) return { track: track.clone(), w: sw, h: sh, end: () => undefined };
  const G = (globalThis as { MediaStreamTrackGenerator?: new (o: { kind: "video" }) => MediaStreamTrack & { writable: WritableStream<VideoFrame> } }).MediaStreamTrackGenerator, direct = !!G && !!processorOf();
  const board: HTMLCanvasElement | OffscreenCanvas = direct ? new OffscreenCanvas(w, h) : Object.assign(document.createElement("canvas"), { width: w, height: h }), x = board.getContext("2d", { alpha: false }) as CanvasRenderingContext2D; x.imageSmoothingQuality = "high";
  const gen = direct ? new G!({ kind: "video" }) : null, pen = gen?.writable.getWriter(); let shown: ImageBitmap | null = null, face: ImageBitmap | null = null, at = 0, busy = false;
  const draw = () => {
    const now = performance.now(); if (!shown || now - at < 1000 / plan.fps - 3) return; at = now; const fw = shown.width, fh = shown.height, s = Math.min(w / (fw * a.w), h / (fh * a.h)), dw = fw * a.w * s, dh = fh * a.h * s; if (dw < w - 1 || dh < h - 1) { x.fillStyle = "#0b1020"; x.fillRect(0, 0, w, h); } x.drawImage(shown, fw * a.x, fh * a.y, fw * a.w, fh * a.h, (w - dw) / 2, (h - dh) / 2, dw, dh);
    if (face) { const r = Math.min(w, h) * 0.13, m = r * 0.3, cx = plan.corner.endsWith("l") ? m + r : w - m - r, cy = plan.corner.startsWith("t") ? m + r : h - m - r, q = Math.min(face.width, face.height); x.save(); x.beginPath(); x.arc(cx, cy, r, 0, 7); x.clip(); x.translate(cx, cy); x.scale(-1, 1); x.drawImage(face, (face.width - q) / 2, (face.height - q) / 2, q, q, -r, -r, 2 * r, 2 * r); x.restore(); x.beginPath(); x.arc(cx, cy, r, 0, 7); x.lineWidth = Math.max(2, r * 0.05); x.strokeStyle = "#fff"; x.stroke(); }
    if (pen && (pen.desiredSize ?? 1) > 0) void pen.write(new VideoFrame(board as OffscreenCanvas, { timestamp: Math.round(now * 1000) })).catch(() => undefined);
  };
  const ends = [eachFrame(mine.screen, (f) => { if (busy) return; busy = true; void createImageBitmap(f as ImageBitmapSource).then((b) => { shown?.close(); shown = b; draw(); }).catch(() => undefined).finally(() => { busy = false; }); })];
  if (cam) { let b2 = false; ends.push(eachFrame(cam, (f) => { if (b2) return; b2 = true; void createImageBitmap(f as ImageBitmapSource).then((b) => { face?.close(); face = b; draw(); }).catch(() => undefined).finally(() => { b2 = false; }); })); }
  // A screen on which nothing moves sends no pictures; the recording still needs some
  const beat = setInterval(draw, 250); for (let i = 0; i < 100 && !shown; i++) await new Promise((r) => setTimeout(r, 30));
  const out = gen ?? (board as HTMLCanvasElement).captureStream(plan.fps).getVideoTracks()[0]; return { track: out, w, h, end: () => { clearInterval(beat); ends.forEach((f) => f()); void pen?.close().catch(() => undefined); out.stop(); shown?.close(); face?.close(); } };
}

export const pauseRecording = () => { if (state.phase === "recording") { run?.rec?.pause(); say({ phase: "paused", done: state.done + performance.now() - state.since, since: 0 }); } };
export const resumeRecording = () => { if (state.phase === "paused") { run?.rec?.resume(); say({ phase: "recording", since: performance.now() }); } };
export function stopRecording() { const r = run?.rec; if (!r || r.state === "inactive") return; if (state.since) say({ done: state.done + performance.now() - state.since, since: 0 }); say({ phase: "finishing" }); r.stop(); }
/** Ends it without a file. */
export function cancelRecording() { if (!run) return; areaPicked(null); const r = run; if (r?.rec && r.rec.state !== "inactive") { r.thrown = true; r.rec.stop(); return; } r.ends.forEach((f) => f()); stopAll(r.screen); r.extra.forEach(stopAll); run = null; say(START); }
/** Throws away what there is and begins again with the same window. */
export function restartRecording() { if (run?.rec && run.rec.state !== "inactive") { run.again = true; run.rec.stop(); } }
export function setMic(on: boolean) { if (run?.micGain) run.micGain.gain.value = on ? 1 : 0; say({ mic: on }); }
export const addNote = (text: string) => { const at = Math.round(secondsNow() * 10) / 10; say({ notes: [...state.notes, { at, text: text.trim() || `Moment ${state.notes.length + 1}` }].slice(0, 100) }); };
