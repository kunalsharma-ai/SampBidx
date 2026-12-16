"use client";
import { motion } from "motion/react";
import { Building2, Crown, Layers3, ShieldCheck, Sparkles, Users } from "lucide-react";

const Row = ({ icon, title, text, i }: { icon: React.ReactNode; title: string; text: string; i: number }) => (
  <motion.div initial={{ opacity: 0, x: -20 }} animate={{ opacity: 1, x: 0 }} transition={{ delay: 0.3 + i * 0.12 }} className="flex gap-4">
    <div className="grid size-11 shrink-0 place-items-center rounded-2xl bg-white/8 text-amber-300 ring-1 ring-white/10">{icon}</div>
    <div><div className="font-bold">{title}</div><div className="text-sm text-slate-400">{text}</div></div>
  </motion.div>
);

export function ConsoleSide() {
  return (
    <div className="space-y-6">
      <h2 className="text-4xl font-extrabold leading-tight tracking-tight">Run the whole <span className="bg-[linear-gradient(90deg,#fbbf24,#f97316,#e11d48)] bg-clip-text text-transparent">SampBidX</span> platform from one place.</h2>
      <Row i={0} icon={<Building2 className="size-5" />} title="Clients and subscriptions" text="Create client workspaces, plans, prices and renewals." />
      <Row i={1} icon={<Layers3 className="size-5" />} title="Feature library" text="Add, rename, lock or switch off any feature for every client." />
      <Row i={2} icon={<ShieldCheck className="size-5" />} title="Secure by default" text="One console account, temporary first password and two-step verification." />
    </div>
  );
}

export function WorkspaceSide({ org }: { org?: string }) {
  return (
    <div className="space-y-6">
      <h2 className="text-4xl font-extrabold leading-tight tracking-tight">{org ? <>{org} on </> : null}<span className="bg-[linear-gradient(90deg,#fbbf24,#f97316,#e11d48)] bg-clip-text text-transparent">Bid smart. Win more.</span></h2>
      <Row i={0} icon={<Crown className="size-5" />} title="Super Workspace" text="Your organisation's control room and team capacity." />
      <Row i={1} icon={<Users className="size-5" />} title="Bid Manager" text="Allocate RFQs, review quotations and track the team." />
      <Row i={2} icon={<Sparkles className="size-5" />} title="Bid Executive" text="Today's tasks, deadlines and quick quotation building." />
    </div>
  );
}
