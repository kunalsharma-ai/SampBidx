import { ConsoleShell } from "@/components/shells/ConsoleShell";
export default function L({ children }: { children: React.ReactNode }) {
  return <ConsoleShell>{children}</ConsoleShell>;
}
