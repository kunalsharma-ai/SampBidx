"use client";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState, type ReactNode } from "react";
import { motion } from "motion/react";
import { Award, BookOpen, Briefcase, Cake, Camera, ExternalLink, FileText, GraduationCap, Hash, Heart, Languages, ListTodo, Lock, Mail, MapPin, MessageCircle, Pencil, Phone, ShieldCheck, Sparkles, Star, Trophy, User, UserRound, type LucideIcon } from "lucide-react";
import { ABOUT_PARTS, countryByCode, FIELD_LABEL, PRIVATE_FIELDS, SECTION_LABEL, SKILL_CATEGORIES, SKILL_LEVELS, type ListSection, type PresenceStatus, type ProfileEntry, type ProfileSection, type ProfileView, type Share, type Skill } from "@sampbidx/core";
import { Badge, Button, Empty, PageHeader, Skeleton, errorText, useToast } from "@/components/ui";
import { Avatar } from "@/components/ui/Avatar";
import { ApiError, post } from "@/lib/api";
import { canUse, useApi, useMe } from "@/lib/hooks";
import { cx, fmtDay, timeAgo } from "@/lib/format";
import { PERSON } from "@/lib/presence";
import { ROLE_LABEL, ROLE_TONE, type Role } from "@/lib/people";
import { Banner, themeVars } from "./Banner";
import { MoodLine, StatusPill } from "./Status";
import { RichText } from "./Rich";

export type LivePresence = { status: PresenceStatus; since: string | null; mood: string | null; message: string | null; lastActiveAt: string | null };
export const SECTION_ICON: Record<ProfileSection, LucideIcon> = { about: User, skills: Sparkles, experience: Briefcase, responsibilities: ListTodo, achievements: Trophy, education: GraduationCap, certifications: Award, training: BookOpen, languages: Languages, interests: Heart, personal: UserRound };
const FIELD_ICON: Record<(typeof PRIVATE_FIELDS)[number], LucideIcon> = { email: Mail, phone: Phone, altPhone: Phone, dob: Cake, age: Cake, gender: UserRound, country: MapPin, state: MapPin, city: MapPin, location: MapPin, employeeCode: Hash };
export const SHARE_LABEL: Record<Share, string> = { ME: "Only me", TEAM: "My team", ORG: "Everyone" };
export const fileHref = (id: string) => `/api/profile/certificates/${id}`;
const month = (m: string) => new Date(`${m}-01T00:00:00Z`).toLocaleDateString(undefined, { month: "short", year: "numeric", timeZone: "UTC" });
const FileLink = ({ f }: { f: { id: string; name: string } }) => <a href={fileHref(f.id)} target="_blank" rel="noopener noreferrer" className="mt-1 inline-flex max-w-full items-center gap-1.5 text-xs font-semibold text-(--pt) hover:underline"><FileText className="size-3.5 shrink-0" /><span className="truncate" data-no-translate>{f.name}</span><ExternalLink className="size-3 shrink-0" /></a>;

function Years({ e }: { e: ProfileEntry }) {
  if (!e.from && !e.to && !e.current) return null;
  return <span className="whitespace-nowrap text-xs muted">{e.from && <span data-no-translate>{month(e.from)}</span>}{e.from && (e.to || e.current) && " – "}{e.current ? <span>today</span> : e.to && <span data-no-translate>{month(e.to)}</span>}</span>;
}

function Skills({ skills }: { skills: Skill[] }) {
  const top = skills.filter((s) => s.top); const groups = SKILL_CATEGORIES.map((c) => [c, skills.filter((s) => s.category === c)] as const).filter(([, l]) => l.length);
  return (
    <div className="space-y-5">
      {top.length > 0 && <div className="flex flex-wrap gap-2">{top.map((s, i) => <motion.span key={s.id} initial={{ opacity: 0, scale: 0.85 }} animate={{ opacity: 1, scale: 1 }} transition={{ delay: i * 0.05 }} className="inline-flex items-center gap-1.5 rounded-full px-3 py-1.5 text-sm font-bold text-white" style={{ background: "linear-gradient(120deg, var(--pa), var(--pb))" }}><Star className="size-3.5 fill-current" /><span data-no-translate>{s.name}</span></motion.span>)}</div>}
      {groups.map(([c, list]) => (
        <div key={c}><h4 className="mb-2 text-xs font-bold uppercase tracking-wider muted">{c}</h4>
          <ul className="grid gap-x-6 gap-y-3.5 sm:grid-cols-2">{list.map((s) => <li key={s.id} className="min-w-0">
            <div className="flex items-baseline justify-between gap-2 text-sm"><b className="min-w-0 break-words" data-no-translate>{s.name}</b><span className="shrink-0 text-xs muted"><span>{SKILL_LEVELS[s.level - 1]}</span>{s.years !== null && <span> · <span className="tabular-nums">{s.years}</span> <span>{s.years === 1 ? "year" : "years"}</span></span>}</span></div>
            <div role="img" aria-label={`${SKILL_LEVELS[s.level - 1]}, ${s.level} of 5`} className="mt-1.5 h-2 overflow-hidden rounded-full bg-[color-mix(in_oklab,currentColor_10%,transparent)]"><motion.div className="h-full rounded-full" style={{ background: "linear-gradient(90deg, var(--pa), var(--pb))" }} initial={{ width: 0 }} animate={{ width: `${s.level * 20}%` }} transition={{ type: "spring", stiffness: 70, damping: 18 }} /></div>
            {s.note && <p className="mt-1.5 whitespace-pre-line text-xs muted" data-no-translate>{s.note}</p>}{s.file && <FileLink f={s.file} />}
          </li>)}</ul></div>
      ))}
    </div>
  );
}

function Entries({ kind, list }: { kind: ListSection; list: ProfileEntry[] }) {
  if (kind === "interests") return <div className="flex flex-wrap gap-2">{list.map((e) => <span key={e.id} data-no-translate className="rounded-full border px-3 py-1 text-sm">{e.title}</span>)}</div>;
  if (kind === "languages") return <ul className="space-y-2">{list.map((e) => <li key={e.id} className="flex items-center justify-between gap-3 text-sm"><b data-no-translate>{e.title}</b><Badge>{e.level}</Badge></li>)}</ul>;
  if (kind === "responsibilities") return <ul className="space-y-2.5">{list.map((e) => <li key={e.id} className="flex gap-2.5 text-sm"><span className="mt-1.5 size-2 shrink-0 rounded-full" style={{ background: "var(--pa)" }} /><span className="min-w-0"><b data-no-translate>{e.title}</b>{e.note && <span className="block whitespace-pre-line muted" data-no-translate>{e.note}</span>}</span></li>)}</ul>;
  return (
    <ol className="relative space-y-5 border-s-2 ps-5" style={{ borderColor: "color-mix(in oklab, var(--pa) 30%, transparent)" }}>{list.map((e) => (
      <li key={e.id} className="relative"><span aria-hidden className="absolute -start-[1.68rem] top-1 size-3 rounded-full border-2 border-(--surface-solid)" style={{ background: "var(--pa)" }} />
        <div className="flex flex-wrap items-baseline justify-between gap-x-3"><b className="min-w-0 break-words text-sm" data-no-translate>{e.title}</b><Years e={e} /></div>
        {e.org && <div className="text-sm" style={{ color: "var(--pt)" }} data-no-translate>{e.org}</div>}{e.note && <p className="mt-1 whitespace-pre-line text-sm muted" data-no-translate>{e.note}</p>}{e.file && <FileLink f={e.file} />}
      </li>))}</ol>
  );
}

const shownValue = (k: string, v: string) => (k === "dob" ? fmtDay(v) : k === "country" ? countryByCode(v)?.name ?? v : v);
function Personal({ v }: { v: ProfileView }) {
  return <dl className="space-y-3">{PRIVATE_FIELDS.filter((k) => v.personal[k]).map((k) => { const I = FIELD_ICON[k], x = v.personal[k]!, s = v.sharing?.[k]; return (
    <div key={k} className="flex items-start gap-3 text-sm"><span className="grid size-8 shrink-0 place-items-center rounded-lg" style={{ background: "color-mix(in oklab, var(--pa) 13%, transparent)", color: "var(--pt)" }}><I className="size-4" /></span>
      <div className="min-w-0 flex-1"><dt className="text-xs muted">{FIELD_LABEL[k]}</dt><dd className="break-words font-semibold" data-no-translate>{k === "email" ? <a href={`mailto:${x}`} className="hover:underline">{x}</a> : k === "phone" || k === "altPhone" ? <a href={`tel:${x.replace(/\s/g, "")}`} dir="ltr" className="hover:underline">{x}</a> : shownValue(k, x)}</dd></div>
      {s && <span className="mt-1 inline-flex shrink-0 items-center gap-1 text-[0.7rem] muted">{s === "ME" && <Lock className="size-3" />}<span>{SHARE_LABEL[s]}</span></span>}</div>); })}</dl>;
}

const has = (v: ProfileView, s: ProfileSection) => (s === "about" ? Object.keys(v.about).length > 0 : s === "skills" ? v.skills.length > 0 : s === "personal" ? Object.keys(v.personal).length > 0 : !!v.lists[s]?.length);
const CARD: Record<string, string> = { soft: "card", outline: "rounded-(--radius) border-2 bg-transparent", tinted: "rounded-(--radius) border" };
const SIDE: ProfileSection[] = ["personal", "languages", "interests", "responsibilities"];

/** A profile exactly as one viewer may see it. The server decides what is in `v`; nothing is hidden here. */
export function ProfileLayout({ v, live, actions, onPhoto, onBanner }: { v: ProfileView; live: LivePresence | null; actions?: ReactNode; onPhoto?: () => void; onBanner?: () => void }) {
  const { layout, card } = v.look; const centre = layout === "spotlight"; const shown = v.order.filter((s) => has(v, s)); const size = centre ? 148 : 116;
  const box = (s: ProfileSection, i: number) => { const I = SECTION_ICON[s]; return (
    <motion.section key={s} initial={{ opacity: 0, y: 14 }} animate={{ opacity: 1, y: 0 }} transition={{ delay: Math.min(i, 6) * 0.05, type: "spring", stiffness: 220, damping: 26 }} className={cx(CARD[card] ?? CARD.soft, "min-w-0 p-5 md:p-6")} style={card === "soft" ? undefined : { borderColor: "color-mix(in oklab, var(--pa) 32%, transparent)", ...(card === "tinted" ? { background: "color-mix(in oklab, var(--pa) 8%, var(--surface-solid))" } : {}) }}>
      <h3 className="mb-4 flex items-center gap-2.5 text-base font-extrabold"><span className="grid size-8 place-items-center rounded-xl text-white" style={{ background: "linear-gradient(135deg, var(--pa), var(--pb))" }}><I className="size-4" /></span>{SECTION_LABEL[s]}</h3>
      {s === "about" ? <div className="space-y-4">{ABOUT_PARTS.filter((p) => v.about[p.key]).map((p) => <div key={p.key}>{p.key !== "intro" && <h4 className="mb-1 text-xs font-bold uppercase tracking-wider muted">{p.label}</h4>}<RichText html={v.about[p.key]!} className={p.key === "intro" ? "text-base" : "text-sm"} /></div>)}</div> : s === "skills" ? <Skills skills={v.skills} /> : s === "personal" ? <Personal v={v} /> : <Entries kind={s} list={v.lists[s]!} />}
    </motion.section>); };
  const main = shown.filter((s) => !SIDE.includes(s)), side = shown.filter((s) => SIDE.includes(s)); const two = layout !== "timeline" && main.length > 0 && side.length > 0;
  return (
    <div style={themeVars(v.look.theme)} className={cx("space-y-5", layout === "timeline" && "mx-auto max-w-3xl")}>
      <header className={cx(CARD[card === "outline" ? "soft" : card] ?? CARD.soft, "overflow-hidden")}>
        <Banner look={v.look} photo={v.banner} className={centre ? "h-44 md:h-56" : "h-32 md:h-48"}>{onBanner && <button type="button" onClick={onBanner} className="absolute end-3 top-3 inline-flex items-center gap-1.5 rounded-full bg-black/55 px-3 py-1.5 text-xs font-bold text-white backdrop-blur transition hover:bg-black/75"><Camera className="size-3.5" /><span>Banner</span></button>}</Banner>
        <div className={cx("relative flex flex-wrap gap-x-5 gap-y-3 px-5 pb-6 md:px-7", centre && "flex-col items-center text-center")}>
          <div className="relative shrink-0" style={{ marginTop: -size / 2 }}><Avatar name={v.name} photo={v.photo} status={live?.status} hideStatus={!live} size={size} ring="var(--surface-solid)" />{onPhoto && <button type="button" onClick={onPhoto} aria-label="Change profile picture" title="Change profile picture" className="absolute end-0 top-0 grid size-9 place-items-center rounded-full border-2 border-(--surface-solid) text-white shadow transition hover:scale-110" style={{ background: "var(--pa)" }}><Camera className="size-4" /></button>}</div>
          <div className={cx("min-w-0", centre ? "w-full" : "flex-1 basis-64 pt-3")}>
            <h2 className="break-words text-2xl font-extrabold tracking-tight md:text-3xl" data-no-translate>{v.name}</h2>
            {v.fullName !== v.name && <div className="text-xs muted" data-no-translate>{v.fullName}</div>}
            {v.headline && <p className="mt-1 text-sm md:text-base" data-no-translate>{v.headline}</p>}
            <div className={cx("mt-2.5 flex flex-wrap items-center gap-1.5 text-sm", centre && "justify-center")}>
              {v.title && <span className="font-semibold" style={{ color: "var(--pt)" }} data-no-translate>{v.title}</span>}{v.department && <span className="muted" data-no-translate>{v.title && "· "}{v.department}</span>}
              {v.role && <Badge tone={v.role === "CONSOLE" ? "accent" : ROLE_TONE[v.role as Role]}>{v.role === "CONSOLE" ? "Console Admin" : ROLE_LABEL[v.role as Role]}</Badge>}{v.team && <Badge><span data-no-translate>{v.team.name}</span></Badge>}{v.workspace && <Badge><span data-no-translate>{v.workspace}</span></Badge>}
            </div>
            {live && <div className={cx("mt-3 flex flex-wrap items-center gap-2.5 text-sm", centre && "justify-center")}><StatusPill status={live.status} />{live.status === "OFFLINE" && live.lastActiveAt && <span className="text-xs muted"><span>Last active</span> <span>{timeAgo(live.lastActiveAt)}</span></span>}<MoodLine mood={live.mood} message={live.message} /></div>}
          </div>
          {actions && <div className={cx("flex flex-wrap items-start gap-2 pt-3", centre && "justify-center pt-0")}>{actions}</div>}
        </div>
      </header>
      {two ? <div className={cx("grid items-start gap-5", centre ? "lg:grid-cols-[1.6fr_1fr]" : "lg:grid-cols-[1fr_1.9fr]")}><div className={cx("min-w-0 space-y-5", centre && "lg:order-2")}>{side.map(box)}</div><div className="min-w-0 space-y-5">{main.map(box)}</div></div> : shown.map(box)}
    </div>
  );
}

/** The profile of a colleague, or one's own as others see it. */
export function PersonPage({ id, base }: { id: string; base: string }) {
  const { data: me } = useMe(); const { data: v, error } = useApi<ProfileView & { presence: LivePresence | null }>(`${PERSON}${id}`, { refreshInterval: 60_000 }); const router = useRouter(); const toast = useToast(); const [busy, setBusy] = useState(false);
  const message = async () => { setBusy(true); try { const c = await post<{ id: string }>("/chat/conversations", { kind: "DIRECT", userId: id }); router.push(`${base}/chat?c=${c.id}`); } catch (e) { toast({ tone: "bad", text: errorText(e) }); setBusy(false); } };
  const gone = error instanceof ApiError && error.status === 404;
  if (gone || (error && !v)) return <><PageHeader title="Profile" /><div className="card"><Empty icon={<ShieldCheck className="size-7" />} title={gone ? "This profile is not available to you" : "The profile could not be loaded"} text={gone ? "The person may have left, or belongs to a team you do not see." : "Check your connection and try again."} action={<Link href={`${base}/team-status`}><Button variant="outline">Back to Team Status</Button></Link>} /></div></>;
  if (!v) return <Skeleton className="h-[32rem]" />;
  const self = me?.id === id; const empty = !v.order.some((s) => has(v, s));
  return (
    <div className="space-y-5">
      <ProfileLayout v={v} live={v.presence} actions={self ? <Link href={`${base}/profile`}><Button icon={<Pencil className="size-4" />}>Edit my profile</Button></Link> : me?.level !== "console" && canUse(me, "workspace_chat", "edit") ? <Button variant="outline" loading={busy} icon={<MessageCircle className="size-4" />} onClick={message}>Message</Button> : undefined} />
      {empty && !self && <p className="text-center text-sm muted"><span data-no-translate>{v.name}</span> <span>has not shared more details yet.</span></p>}
    </div>
  );
}
