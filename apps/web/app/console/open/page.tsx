"use client";
import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import { Unplug } from "lucide-react";
import { AuthShell } from "@/components/auth/AuthShell";
import { finishSignIn } from "@/components/auth/forms";
import { BrandLoader } from "@/components/brand/Logo";
import { post, ApiError } from "@/lib/api";
import { takeReturn } from "@/lib/routing";

/** Opened from the Master Console with a one-time code after "#". It leaves the address at once and is traded for the normal Console session. */
export default function OpenConsole() {
  const ran = useRef(false);
  const [problem, setProblem] = useState<string | null>(null);
  useEffect(() => {
    if (ran.current) return;
    ran.current = true;
    const code = window.location.hash.slice(1);
    window.history.replaceState(null, "", window.location.pathname);
    (async () => {
      const r = await post<{ stage: string }>("/auth/console/open", { code });
      takeReturn("console"); // A page remembered in this tab may belong to somebody else
      await finishSignIn(r.stage, true);
    })().catch((e) => setProblem(e instanceof ApiError && e.status !== 0 ? e.message : "The connection was interrupted. Open the console from the Master Console again."));
  }, []);
  if (!problem) return <BrandLoader label="Opening the console" />;
  return (
    <AuthShell variant="console">
      <div className="space-y-5">
        <h1 className="flex items-center gap-2 text-2xl font-extrabold tracking-tight"><Unplug className="size-6 shrink-0 text-(--warn)" /><span className="min-w-0">The console did not open</span></h1>
        <p role="alert">{problem}</p>
        <Link href="/console/login" className="ab"><span className="ab-in"><span>Go to Console sign-in</span></span></Link>
      </div>
    </AuthShell>
  );
}
