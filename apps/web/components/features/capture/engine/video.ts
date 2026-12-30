import { keptPieces, movedTime, type Piece, type TimeNote } from "@sampbidx/core";
/** Work on finished recordings, all of it in the browser. The library is loaded only when it is needed. */
const lib = () => import("mediabunny");
const open = async (b: Blob) => { const m = await lib(); return { m, input: new m.Input({ source: new m.BlobSource(b), formats: m.ALL_FORMATS }) }; };
export type Container = "webm" | "mp4";
export const containerOf = (b: Blob): Container => (b.type.includes("mp4") ? "mp4" : "webm");

/** Browsers write recordings without a length and without an index. This adds both, without changing the picture. */
export async function finished(b: Blob): Promise<Blob> {
  try {
    const { m, input } = await open(b), target = new m.BufferTarget(), kind = containerOf(b); const output = new m.Output({ format: kind === "mp4" ? new m.Mp4OutputFormat({ fastStart: "in-memory" }) : new m.WebMOutputFormat(), target });
    const c = await m.Conversion.init({ input, output, showWarnings: false }); if (!c.isValid) return b; await c.execute(); return target.buffer?.byteLength ? new Blob([target.buffer], { type: `video/${kind}` }) : b;
  } catch { return b; }
}
export async function facts(b: Blob): Promise<{ seconds: number; w: number; h: number; sound: boolean }> {
  const { input } = await open(b), v = await input.getPrimaryVideoTrack(), a = await input.getPrimaryAudioTrack(); if (!v) throw new Error("This recording has no picture"); return { seconds: await input.computeDuration(), w: v.displayWidth, h: v.displayHeight, sound: !!a };
}
/** Small pictures spread over the recording */
export async function strip(b: Blob, seconds: number, n: number, height: number, got: (i: number, c: HTMLCanvasElement) => void) {
  const { m, input } = await open(b), v = await input.getPrimaryVideoTrack(); if (!v || !(await v.canDecode())) return; const from = await v.getFirstTimestamp(), sink = new m.CanvasSink(v, { height, fit: "contain", poolSize: 0 }), at = [...Array(n)].map((_, i) => from + (seconds * (i + 0.3)) / n); let i = 0;
  for await (const c of sink.canvasesAtTimestamps(at)) { if (c) got(i, c.canvas as HTMLCanvasElement); i++; }
}
export async function frameAt(b: Blob, second: number): Promise<HTMLCanvasElement | null> { const { m, input } = await open(b), v = await input.getPrimaryVideoTrack(); if (!v || !(await v.canDecode())) return null; const from = await v.getFirstTimestamp(), c = await new m.CanvasSink(v, { poolSize: 0 }).getCanvas(Math.max(from, second)); return (c?.canvas as HTMLCanvasElement) ?? null; }

export interface Export { cuts: Piece[]; seconds: number; to: Container; /** Height in pixels when it should be smaller */ height?: number; small?: boolean; progress: (p: number) => void; stop?: AbortSignal }
/** Which containers this browser can write */
export async function canWrite(to: Container, w = 1280, h = 720): Promise<boolean> { const m = await lib(); return !!(await m.getFirstEncodableVideoCodec(to === "mp4" ? ["avc"] : ["vp9", "vp8"], { width: w, height: h })); }
/** Leaves the cut parts out and writes a new file. Without cuts and changes the original is returned, in full quality. */
export async function exportVideo(b: Blob, o: Export): Promise<Blob> {
  const kept = keptPieces(o.seconds, o.cuts), whole = kept.length === 1 && kept[0].from === 0 && kept[0].to === o.seconds; if (!kept.length) throw new Error("Everything is cut out. Leave at least one part."); if (whole && o.to === containerOf(b) && !o.height && !o.small) return b;
  const { m, input } = await open(b), v = await input.getPrimaryVideoTrack(), a = await input.getPrimaryAudioTrack(); if (!v || !(await v.canDecode())) throw new Error("This browser cannot open the recording for editing. You can download it as it is.");
  const k = o.height && o.height < v.displayHeight ? o.height / v.displayHeight : 1, w = Math.round((v.displayWidth * k) / 2) * 2, h = Math.round((v.displayHeight * k) / 2) * 2, codec = await m.getFirstEncodableVideoCodec(o.to === "mp4" ? ["avc"] : ["vp9", "vp8"], { width: w, height: h }); if (!codec) throw new Error(`This browser cannot write ${o.to === "mp4" ? "MP4" : "WebM"} files. Choose the other format.`);
  const target = new m.BufferTarget(), output = new m.Output({ format: o.to === "mp4" ? new m.Mp4OutputFormat({ fastStart: "in-memory" }) : new m.WebMOutputFormat(), target }); const vs = new m.VideoSampleSource({ codec, bitrate: Math.round(Math.max(600_000, w * h * (o.small ? 0.8 : 2.2))), keyFrameInterval: 3 }); output.addVideoTrack(vs, { frameRate: undefined });
  const ac = a && (await a.canDecode()) ? await m.getFirstEncodableAudioCodec(o.to === "mp4" ? ["aac", "opus"] : ["opus"], { numberOfChannels: a.numberOfChannels, sampleRate: a.sampleRate }) : null, as = ac ? new m.AudioSampleSource({ codec: ac, bitrate: 128_000 }) : null; if (as) output.addAudioTrack(as);
  await output.start(); const total = kept.reduce((s, p) => s + p.to - p.from, 0), check = () => { if (o.stop?.aborted) throw new Error("Stopped"); };
  try {
    const pictures = async () => {
      const sink = new m.VideoSampleSink(v), board = k < 1 ? new OffscreenCanvas(w, h) : null, x = board?.getContext("2d") ?? null; let base = 0;
      for (const p of kept) {
        for await (const s of sink.samples(p.from, p.to)) {
          check(); const from = Math.max(p.from, s.timestamp), end = Math.min(p.to, s.timestamp + Math.max(s.duration, 0.001)), t = base + from - p.from; let put = s; if (board && x) { s.draw(x, 0, 0, w, h); put = new m.VideoSample(board, { timestamp: t, duration: end - from }); s.close(); } else { put.setTimestamp(t); put.setDuration(end - from); }
          await vs.add(put); put.close(); o.progress(Math.min(0.99, t / total));
        }
        base += p.to - p.from;
      }
      vs.close();
    };
    const sound = async () => {
      if (!as || !a) return; const sink = new m.AudioSampleSink(a); let base = 0;
      for (const p of kept) { for await (const s of sink.samples(p.from, p.to)) { check(); const t = s.timestamp; if (t < p.from - 0.001 || t + s.duration > p.to + 0.03) { s.close(); continue; } s.setTimestamp(base + t - p.from); await as.add(s); s.close(); } base += p.to - p.from; } as.close();
    };
    await Promise.all([pictures(), sound()]); await output.finalize();
  } catch (e) { await output.cancel().catch(() => undefined); throw e; }
  o.progress(1); return new Blob([target.buffer!], { type: `video/${o.to}` });
}
export const shiftNotes = (notes: TimeNote[], seconds: number, cuts: Piece[]): TimeNote[] => { const kept = keptPieces(seconds, cuts); return notes.flatMap((n) => { const at = movedTime(n.at, kept); return at === null ? [] : [{ ...n, at }]; }); };

/** A moving picture without sound for mails and chats: 8 pictures a second, at most 30 seconds. */
export async function toGif(b: Blob, seconds: number, cuts: Piece[], progress: (p: number) => void, stop?: AbortSignal): Promise<Blob> {
  const [{ m, input }, gif] = await Promise.all([open(b), import("gifenc")]), v = await input.getPrimaryVideoTrack(); if (!v || !(await v.canDecode())) throw new Error("This browser cannot open the recording for editing.");
  const w = Math.min(720, v.displayWidth), kept = keptPieces(seconds, cuts), at: number[] = []; for (const p of kept) for (let t = p.from; t < p.to && at.length < 240; t += 0.125) at.push(t);
  const e = gif.GIFEncoder(), sink = new m.CanvasSink(v, { width: w, poolSize: 1 }); let i = 0;
  for await (const c of sink.canvasesAtTimestamps(at)) { if (stop?.aborted) throw new Error("Stopped"); i++; if (!c) continue; const k = c.canvas, d = (k.getContext("2d") as CanvasRenderingContext2D).getImageData(0, 0, k.width, k.height).data, colours = gif.quantize(d, 256); e.writeFrame(gif.applyPalette(d, colours), k.width, k.height, { palette: colours, delay: 125 }); progress(i / at.length); await new Promise((r) => setTimeout(r)); }
  e.finish(); return new Blob([e.bytes() as BlobPart], { type: "image/gif" });
}
