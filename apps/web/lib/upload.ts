"use client";
import { post } from "./api";

export interface UploadedFile { id: string; name: string; mime: string; size: number }
export const MAX_UPLOAD = 8 * 1024 * 1024;

export const toBase64 = (f: File) => new Promise<string>((resolve, reject) => {
  const r = new FileReader();
  r.onload = () => resolve(String(r.result).split(",")[1] ?? "");
  r.onerror = () => reject(r.error);
  r.readAsDataURL(f);
});

/** Uploads files one by one. `endpoint` is /files (signed-in) or /public/onboarding/:token/files. */
export async function uploadFiles(files: FileList | File[], scope: string, endpoint = "/files"): Promise<UploadedFile[]> {
  const out: UploadedFile[] = [];
  for (const f of Array.from(files)) {
    if (f.size > MAX_UPLOAD) throw new Error(`${f.name} is larger than 8 MB`);
    out.push(await post<UploadedFile>(endpoint, { scope, name: f.name, mime: f.type || "application/octet-stream", dataBase64: await toBase64(f) }));
  }
  return out;
}

export const fileUrl = (id: string) => `/api/files/${id}`;
export const fmtSize = (n: number) => (n < 1024 ? `${n} B` : n < 1048576 ? `${(n / 1024).toFixed(0)} KB` : `${(n / 1048576).toFixed(1)} MB`);
