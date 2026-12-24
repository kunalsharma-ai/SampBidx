"use client";
import { FormEvent, Suspense, useEffect, useState } from "react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { motion } from "motion/react";
import { ArrowLeft, ArrowRight, Building2, Ticket, Users } from "lucide-react";
import { Button } from "@/components/ui";
import { AuthShell } from "@/components/auth/AuthShell";

const CHOICES = [
  { to: "invite", icon: <Users className="size-5" />, title: "Join my organisation", text: "Someone in your organisation gave you an invitation code. It decides your role and team.", tag: "Invitation code" },
  { to: "organisation", icon: <Building2 className="size-5" />, title: "Register a new organisation", text: "For a company starting on SampBidX. You become its primary Super Admin once the SampBidX team approves the request.", tag: "Approval needed" },
] as const;

function Chooser() {
  const router = useRouter();
  const given = useSearchParams().get("code");
  const [code, setCode] = useState("");
  const open = (c: string) => `/signup/invite?code=${encodeURIComponent(c)}`;
  useEffect(() => { if (given) router.replace(open(given)); }, [given, router]);
  const useCode = (e: FormEvent) => { e.preventDefault(); if (code.trim()) router.push(open(code.trim())); };
  return (
    <AuthShell variant="app" wide>
      <Link href="/login" className="mb-4 inline-flex items-center gap-1 text-xs font-semibold muted hover:text-(--text)"><ArrowLeft className="size-3.5" />Back to sign in</Link>
      <h1 className="text-2xl font-extrabold tracking-tight sm:text-3xl">Create your SampBidX account</h1>
      <p className="mt-1 text-sm muted">Choose how you are joining. Access always follows your organisation's approval and invitation rules.</p>
      <div className="mt-6 space-y-3">
        {CHOICES.map((c, i) => (
          <motion.div key={c.to} initial={{ opacity: 0, y: 14 }} animate={{ opacity: 1, y: 0 }} transition={{ delay: 0.1 + i * 0.08 }}>
            <Link href={`/signup/${c.to}`}
              className="group flex items-center gap-4 rounded-(--radius-sm) border p-4 transition hover:-translate-y-0.5 hover:border-(--accent) hover:shadow-lg" style={{ background: "color-mix(in srgb, var(--surface-solid) 70%, transparent)" }}>
              <span className="grid size-12 shrink-0 place-items-center rounded-2xl text-white transition group-hover:scale-110" style={{ background: "linear-gradient(135deg, var(--accent), var(--accent-2))" }}>{c.icon}</span>
              <span className="flex-1"><span className="flex flex-wrap items-center gap-2 font-bold">{c.title}<span className="rounded-full px-2 py-0.5 text-[10px] font-bold uppercase tracking-wider" style={{ background: "color-mix(in srgb, var(--accent) 14%, transparent)", color: "var(--accent)" }}>{c.tag}</span></span><span className="mt-0.5 block text-sm muted">{c.text}</span></span>
              <ArrowRight className="size-4 transition group-hover:translate-x-1" />
            </Link>
          </motion.div>
        ))}
      </div>
      <form onSubmit={useCode} className="mt-6 rounded-(--radius-sm) border border-dashed p-4">
        <label className="mb-2 flex items-center gap-2 text-sm font-bold" htmlFor="invite"><Ticket className="size-4 text-(--accent)" />Already have an invitation code?</label>
        <div className="flex gap-2"><input id="invite" className="inp flex-1 font-mono uppercase tracking-wider" placeholder="SBX-XXXX-XXXX-XXXX" value={code} onChange={(e) => setCode(e.target.value)} /><Button type="submit" disabled={!code.trim()}>Continue</Button></div>
      </form>
    </AuthShell>
  );
}
export default function Page() { return <Suspense><Chooser /></Suspense>; }
