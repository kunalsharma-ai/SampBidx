import { ExecShell } from "@/components/shells/ExecShell";
export default function L({ children }: { children: React.ReactNode }) {
  return <ExecShell>{children}</ExecShell>;
}
