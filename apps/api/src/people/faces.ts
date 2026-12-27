import type { Prisma } from "@prisma/client";
import { maySee, resolvePresence, SEALED_FIELDS, sanitizeProfile, type PresenceSettings, type PresenceStatus, type ProfileAccount, type ProfileData, type StatusAudience, type Viewer } from "@sampbidx/core";
import sanitizeHtml from "sanitize-html";
import { decryptSecret, encryptSecret } from "../common/crypto";

/** Formatting only: no styles, classes, pictures or scripts. Links open outside the application. */
export const cleanRich = (html: string) => sanitizeHtml(html, {
  allowedTags: ["p", "br", "b", "strong", "i", "em", "u", "s", "ul", "ol", "li", "h3", "blockquote", "a"], allowedAttributes: { a: ["href", "target", "rel"] }, allowedSchemes: ["http", "https", "mailto"], allowProtocolRelative: false,
  transformTags: { div: "p", h1: "h3", h2: "h3", a: (_t, a) => ({ tagName: "a", attribs: { ...(a.href ? { href: a.href } : {}), target: "_blank", rel: "noopener noreferrer nofollow" } }) },
}).trim();

type Stored = { data: Prisma.JsonValue; sealed: string | null } | null | undefined;
export function openProfile(row: Stored): ProfileData {
  const sealed = row?.sealed ? JSON.parse(decryptSecret(row.sealed)) as object : {};
  return sanitizeProfile({ ...(row?.data as object | undefined), ...sealed });
}
export function sealProfile(p: ProfileData): { data: Prisma.InputJsonValue; sealed: string } {
  const data = { ...p } as Record<string, unknown>; const hidden: Record<string, unknown> = {};
  for (const k of SEALED_FIELDS) { hidden[k] = data[k]; delete data[k]; }
  return { data: data as Prisma.InputJsonObject, sealed: encryptSecret(JSON.stringify(hidden)) };
}

export const PERSON = { workspace: { select: { id: true, name: true, archivedAt: true } }, tenant: { select: { name: true, branding: true } }, personal: true } satisfies Prisma.UserInclude;
type Person = Prisma.UserGetPayload<{ include: typeof PERSON }>;
export const account = (x: Person): ProfileAccount => ({
  id: x.id, name: x.name, email: x.email, phone: x.phone, title: x.title, department: x.department, employeeCode: x.employeeCode, role: x.isPlatform ? "CONSOLE" : x.role ?? "MEMBER",
  team: x.workspace && !x.workspace.archivedAt ? { id: x.workspace.id, name: x.workspace.name } : null, workspace: x.tenant ? (x.tenant.branding as { displayName?: string } | null)?.displayName || x.tenant.name : null,
  photo: x.personal?.photoId ?? null, banner: x.personal?.bannerId ?? null,
});

/** Mood and message, when this viewer may read them. */
export const mayReadStatus = (row: { audience: string; audienceIds: string[] }, viewer: Viewer, viewerId: string) => {
  const a = row.audience as StatusAudience;
  return viewer === "SELF" || a === "ORG" || (a === "TEAM" && viewer === "TEAM") || (a === "PEOPLE" && row.audienceIds.includes(viewerId));
};

/** Status and the sessions behind it. */
export const alive = () => ({ presence: true, sessions: { where: { revokedAt: null, expiresAt: { gt: new Date() }, beatAt: { not: null } }, select: { beatAt: true, activeAt: true } } }) satisfies Prisma.UserInclude;
type Alive = Prisma.UserGetPayload<{ include: ReturnType<typeof alive> }>;

/** The availability of one person as this viewer may see it. */
export function presenceFor(x: Alive, p: Pick<ProfileData, "visibility">, viewer: Viewer, viewerId: string, cfg: PresenceSettings, now = new Date()) {
  const pr = x.presence, over = !!pr?.until && pr.until <= now;
  const status = resolvePresence(x.sessions, { status: over ? null : (pr?.manual ?? null) as PresenceStatus | null, until: null }, cfg, now);
  const says = !!pr && mayReadStatus(pr, viewer, viewerId);
  // Someone who chose Offline must look like everyone else who is offline: gone since they chose it.
  const hidden = status === "OFFLINE" && pr?.manual === "OFFLINE", seen = Math.max(pr?.lastActiveAt?.getTime() ?? 0, ...(hidden ? [] : x.sessions.map((s) => s.activeAt?.getTime() ?? 0)));
  return { status, since: pr && status === pr.shown ? pr.since : null, mood: says ? pr!.mood : null, message: says && !over ? pr!.message : null, lastActiveAt: seen && maySee(viewer, p.visibility.lastActive) ? new Date(seen) : null };
}
/** A person as they appear under Team Status. */
export function personFor(x: Person & Alive, viewer: Viewer, viewerId: string, cfg: PresenceSettings, now?: Date) {
  const a = account(x), p = sanitizeProfile(x.personal?.data);
  return { id: a.id, name: p.displayName || a.name, fullName: a.name, title: a.title, role: a.role, team: a.team, workspace: a.workspace, photo: a.photo, banner: a.banner, look: { theme: p.look.theme, banner: p.look.banner }, headline: p.headline, ...presenceFor(x, p, viewer, viewerId, cfg, now) };
}
