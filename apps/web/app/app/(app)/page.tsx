"use client";
import { AdminHome } from "@/components/features/home/AdminHome";
import { MemberHome } from "@/components/features/home/MemberHome";
import { SuperHome } from "@/components/features/home/SuperHome";
import { useMe } from "@/lib/hooks";

/** One address for everyone; the role decides which dashboard it is. */
export default function Home() {
  const { data: me } = useMe();
  if (!me) return null;
  return me.level === "super" ? <SuperHome /> : me.level === "admin" ? <AdminHome base="/app" /> : <MemberHome base="/app" />;
}
