export class ApiError extends Error {
  constructor(public status: number, message: string, public body: Record<string, unknown> = {}) {
    super(message);
  }
  get fields(): { path: string; message: string }[] {
    return (this.body.fields as { path: string; message: string }[]) ?? [];
  }
  get problems(): string[] {
    return (this.body.problems as string[]) ?? [];
  }
}

export async function api<T = unknown>(path: string, opts: { method?: string; body?: unknown } = {}): Promise<T> {
  const res = await fetch(`/api${path}`, {
    method: opts.method ?? "GET",
    credentials: "same-origin",
    headers: { "content-type": "application/json", "x-sbx-csrf": "1" },
    body: opts.body === undefined ? undefined : JSON.stringify(opts.body),
  });
  const text = await res.text();
  const data = text ? JSON.parse(text) : {};
  if (!res.ok) throw new ApiError(res.status, (Array.isArray(data.message) ? data.message.join(", ") : data.message) ?? res.statusText, data);
  return data as T;
}

export const post = <T = unknown>(path: string, body: unknown = {}) => api<T>(path, { method: "POST", body });
export const put = <T = unknown>(path: string, body: unknown = {}) => api<T>(path, { method: "PUT", body });
export const patch = <T = unknown>(path: string, body: unknown = {}) => api<T>(path, { method: "PATCH", body });

export const fetcher = (path: string) => api(path);
export const del = <T = unknown>(path: string) => api<T>(path, { method: "DELETE" });
