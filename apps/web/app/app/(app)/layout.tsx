import { AppShell } from "@/components/shells/AppShell";
export default function L({ children }: { children: React.ReactNode }) {
  return <AppShell>{children}</AppShell>;
}
