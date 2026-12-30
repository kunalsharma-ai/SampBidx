import type { CaptureRules, CaptureSettings, TimeNote } from "@sampbidx/core";
import type { Box, Secret, Word } from "./engine/page";
export interface Folder { id: string; name: string; color: string; n: number }
export interface Overview { rules: CaptureRules; settings: CaptureSettings; used: number; may: { record: boolean; share: boolean }; folders: Folder[]; counts: { images: number; videos: number; favourites: number; links: number }; tags: { tag: string; n: number }[] }
export interface Row { id: string; kind: "IMAGE" | "VIDEO"; name: string; description: string; tags: string[]; favourite: boolean; folderId: string | null; mime: string; size: number; width: number; height: number; durationMs: number; notes: TimeNote[]; createdAt: string; updatedAt: string; links: number; words?: string }
export interface Link { id: string; url: string; title: string; message: string; audience: "ANYONE" | "COMPANY"; password: boolean; allowDownload: boolean; expiresAt: string; expired: boolean; views: number; lastViewAt: string | null; createdAt: string; items: { id: string; name: string; kind: "IMAGE" | "VIDEO" }[] }

export type ShapeName = "star" | "diamond" | "triangle" | "check" | "cross" | "heart";
interface Look { id: string; color: string; width: number }
/** Everything that can lie on a picture, in pixels of the picture. */
export type Item =
  | (Look & { t: "pen" | "marker"; p: number[] })
  | (Look & { t: "line" | "arrow" | "measure"; p: [number, number, number, number] })
  | (Look & { t: "rect" | "ellipse"; b: Box; fill: boolean })
  | (Look & { t: "shape"; shape: ShapeName; b: Box; fill: boolean })
  | (Look & { t: "hide"; how: "blur" | "pixel" | "solid"; b: Box })
  | (Look & { t: "spot"; b: Box })
  | (Look & { t: "text"; x: number; y: number; text: string; font: number; back: boolean })
  | (Look & { t: "callout"; b: Box; tip: [number, number]; text: string; font: number })
  | (Look & { t: "step"; x: number; y: number; n: number; font: number })
  | (Look & { t: "cursor"; x: number; y: number; font: number })
  | (Look & { t: "note"; x: number; y: number; n: number; text: string; font: number })
  | (Look & { t: "picture"; b: Box; image: HTMLCanvasElement });
export type Tool = "select" | Item["t"] | "crop";
export interface Frame { pad: number; back: string; radius: number; shadow: boolean; border: number; borderColor: string; mark: string; markAt: "br" | "bl" | "tr" | "tl" | "tile" }
export const PLAIN: Frame = { pad: 0, back: "#ffffff", radius: 0, shadow: false, border: 0, borderColor: "#0f172a", mark: "", markAt: "br" };
export interface Sheet { base: HTMLCanvasElement; items: Item[]; frame: Frame; /** Text and private data on it, with their places */ words: Word[]; secrets: Secret[] }
