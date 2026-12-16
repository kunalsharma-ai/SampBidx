import { SuperShell } from "@/components/shells/SuperShell";
export default function L({ children }: { children: React.ReactNode }) {
  return <SuperShell>{children}</SuperShell>;
}
