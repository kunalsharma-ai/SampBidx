"use client";
import { Suspense, useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { ArrowRight, TimerOff, Unplug, UserRoundSearch, UserRoundX, UsersRound } from "lucide-react";
import { AuthShell } from "@/components/auth/AuthShell";
import { AuthButton } from "@/components/auth/fields";
import { Alert, finishSignIn } from "@/components/auth/forms";
import { BrandLoader } from "@/components/brand/Logo";
import { api, post, ApiError } from "@/lib/api";
import { leaveFor, startFor, takeReturn, takeTarget } from "@/lib/routing";
import type { Me } from "@/lib/types";

/** The API names the problem, the words are only here. Anything unknown in the address shows the first one. */
const PROBLEMS = {
  expired: [TimerOff, "This link has expired. Go back to SampConnect and click the app again."],
  inactive: [UserRoundX, "Your account here is not active. Ask your admin."],
  unknown: [UserRoundSearch, "We couldn't find your account here. Ask your admin to add you."],
  unreachable: [Unplug, "Couldn't check your sign-in. Try again, or sign in here."],
} as const;
type Problem = keyof typeof PROBLEMS;
type Person = { name: string; email: string };

/** Always the home page: a page that was remembered in this tab may belong to somebody else. */
async function enter(how: string) {
  takeTarget(); takeReturn("app");
  const me = await api<Me>("/auth/me", { timeout: 15_000 });
  if (how === "kept") return leaveFor(startFor(me));
  await finishSignIn(me.stage, false);
}

function Trouble({ problem }: { problem: Problem }) {
  const [Icon, text] = PROBLEMS[problem];
  return (
    <div className="space-y-5">
      <h1 className="flex items-center gap-2 text-2xl font-extrabold tracking-tight"><Icon className="size-6 shrink-0 text-(--warn)" /><span className="min-w-0">{"We couldn't open SampBidx"}</span></h1>
      <p role="alert">{text}</p>
      <Link href="/login" className="ab"><span className="ab-in"><span>Go to sign in</span></span></Link>
    </div>
  );
}

function Row({ label, p }: { label: string; p: Person }) {
  return <div className="min-w-0 rounded-(--radius-sm) border bg-(--surface-2) p-3 text-sm"><div className="text-xs font-semibold muted">{label}</div><div className="break-words font-bold" data-no-translate>{p.name}</div><div className="break-all muted" data-no-translate>{p.email}</div></div>;
}

function Question({ onProblem, onIn }: { onProblem: (p: Problem) => void; onIn: (how: string) => void }) {
  const [q, setQ] = useState<{ current: Person; next: Person } | null>(null);
  const [busy, setBusy] = useState<"yes" | "no" | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const failed = useCallback((e: unknown) => {
    const problem = e instanceof ApiError && e.status === 410 ? (e.body.problem as Problem | undefined) : undefined;
    onProblem(problem ?? "unreachable");
  }, [onProblem]);
  useEffect(() => { api<{ current: Person; next: Person }>("/sampconnect/open/question").then(setQ).catch(failed); }, [failed]);
  async function answer(yes: boolean) {
    setBusy(yes ? "yes" : "no"); setErr(null);
    try { onIn((await post<{ in: string }>("/sampconnect/open/answer", { yes })).in); }
    catch (e) { if (e instanceof ApiError && e.status === 410) failed(e); else { setErr(e instanceof ApiError ? e.message : "Something went wrong. Try again."); setBusy(null); } }
  }
  if (!q) return <BrandLoader label="Signing you in" />;
  return (
    <AuthShell variant="app">
      <div className="space-y-5">
        <h1 className="flex items-center gap-2 text-2xl font-extrabold tracking-tight"><UsersRound className="size-6 shrink-0 text-(--accent)" /><span className="min-w-0">Somebody else is signed in</span></h1>
        <p className="break-words"><span>You are signed in as</span> <b data-no-translate>{q.current.name}</b>. <span>Continue as</span> <b data-no-translate>{q.next.name}</b>?</p>
        <div className="space-y-2"><Row label="Signed in now" p={q.current} /><Row label="From SampConnect" p={q.next} /></div>
        {err && <Alert>{err}</Alert>}
        <div className="space-y-3">
          <AuthButton type="button" busy={busy === "yes"} disabled={!!busy} icon={<ArrowRight />} onClick={() => answer(true)}>Yes, continue</AuthButton>
          <button type="button" className="px-link w-full text-center" disabled={!!busy} onClick={() => answer(false)}>No, stay signed in</button>
        </div>
      </div>
    </AuthShell>
  );
}

/** Where /sampconnect/open ends: into the workspace, a question, or why it did not work. */
function FromSampConnect() {
  const q = useSearchParams(), how = q.get("in"), given = q.get("problem");
  const [problem, setProblem] = useState<Problem | null>(null);
  const go = useCallback((h: string) => { enter(h).catch(() => setProblem("unreachable")); }, []);
  useEffect(() => { if (how) go(how); }, [how, go]);
  const shown = problem ?? (how || q.get("ask") ? null : given && Object.hasOwn(PROBLEMS, given) ? (given as Problem) : "expired");
  if (shown) return <AuthShell variant="app"><Trouble problem={shown} /></AuthShell>;
  return how ? <BrandLoader label="Signing you in" /> : <Question onProblem={setProblem} onIn={go} />;
}
export default function Page() { return <Suspense><FromSampConnect /></Suspense>; }
