"use client";
import Link from "next/link";
import { useEffect } from "react";
import { useRouter } from "next/navigation";
import { motion } from "motion/react";
import { ArrowRight, Crown, LayoutDashboard } from "lucide-react";
import { AuthFrame } from "@/components/auth/AuthFrame";
import { WorkspaceSide } from "@/components/auth/Sides";
import { api } from "@/lib/api";
import { homeFor } from "@/lib/routing";
import type { Me } from "@/lib/types";

export default function Home() {
  const router = useRouter();
  useEffect(() => {
    api<Me>("/auth/me").then((me) => me.stage === "FULL" && router.replace(homeFor(me.level))).catch(() => {});
  }, [router]);
  const Choice = ({ href, icon, title, text, i }: { href: string; icon: React.ReactNode; title: string; text: string; i: number }) => (
    <motion.div initial={{ opacity: 0, y: 12 }} animate={{ opacity: 1, y: 0 }} transition={{ delay: 0.2 + i * 0.1 }}>
      <Link href={href} className="group flex items-center gap-4 rounded-(--radius-sm) border border-white/10 bg-white/5 p-4 transition hover:-translate-y-0.5 hover:border-orange-400/50 hover:bg-white/10">
        <div className="grid size-11 place-items-center rounded-xl bg-[linear-gradient(135deg,#fbbf24,#e11d48)] text-white">{icon}</div>
        <div className="flex-1"><div className="font-bold">{title}</div><div className="text-xs muted">{text}</div></div>
        <ArrowRight className="size-4 transition group-hover:translate-x-1" />
      </Link>
    </motion.div>
  );
  return (
    <AuthFrame side={<WorkspaceSide />}>
      <h1 className="text-2xl font-extrabold">Welcome to SampBidX</h1>
      <p className="mb-6 mt-1 text-sm muted">Every Industry. Every Bid. One Intelligent Platform.</p>
      <div className="space-y-3">
        <Choice i={0} href="/login" icon={<LayoutDashboard className="size-5" />} title="Workspace sign in" text="Super Workspace, Bid Manager and Bid Executive" />
        <Choice i={1} href="/console/login" icon={<Crown className="size-5" />} title="Console Admin" text="Frequent Research platform control" />
      </div>
    </AuthFrame>
  );
}
