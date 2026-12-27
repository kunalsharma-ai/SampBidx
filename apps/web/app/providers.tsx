"use client";
import { ToastProvider } from "@/components/ui";
import { FullText } from "@/components/ui/FullText";
import { MotionConfig } from "motion/react";
import { usePathname } from "next/navigation";
import { PageTranslator, PublicLanguageCorner } from "@/components/PageTranslator";

export function Providers({ children }: { children: React.ReactNode }) {
  const pathname = usePathname() ?? "/";
  return (
    <MotionConfig reducedMotion="user">
      <ToastProvider>{children}<FullText /><PageTranslator /><PublicLanguageCorner pathname={pathname} /></ToastProvider>
    </MotionConfig>
  );
}
