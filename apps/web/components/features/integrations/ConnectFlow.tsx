"use client";
import { useEffect, useState } from "react";
import { ArrowDownToLine, ArrowUpFromLine, Lock, PlugZap } from "lucide-react";
import { Button, Field, Input, Modal, Select, errorText } from "@/components/ui";
import { post, put } from "@/lib/api";
import { cx } from "@/lib/format";
import type { Integration } from "@/components/features/Integrations";
import { AppWordmark, glowOf } from "@/components/brand/AppBrand";
import { sampApp } from "@/lib/apps";
import { ABOUT, AppLogo, Explain, Tags } from "./kit";

type Step = "about" | "details" | "testing" | "done" | "failed";
const HINT: Record<string, { address: string; token: string; example: string }> = {
  sampforce: { address: "The address of your SampForce, as you open it in the browser.", token: "In SampForce: Settings, API keys. The key starts with sbxk_.", example: "https://sampforce.example.com" },
  samptrek: { address: "The address the SampTrek team gave you.", token: "The key or token the SampTrek team gave you.", example: "https://samptrek.example.com" },
  sampconnect: { address: "The address of your SampConnect.", token: "In SampConnect: Integrations, Sampledge modules, SampBidx, Keys and test. The key starts with sk_.", example: "https://connect.example.com" },
};
const EMPTY = { token: "", apiKey: "", username: "", password: "", clientId: "", clientSecret: "", scope: "" };

/** Connecting in three steps. The green picture appears only after the other application itself answered the test. */
export function ConnectFlow({ i, open, onClose: close, onChanged }: { i: Integration; open: boolean; onClose: () => void; onChanged: () => void }) {
  const [step, setStep] = useState<Step>("about"), [url, setUrl] = useState(""), [auth, setAuth] = useState("BEARER"), [cred, setCred] = useState(EMPTY), [error, setError] = useState(""), [result, setResult] = useState<Integration | null>(null);
  useEffect(() => { if (open) { setStep("about"); setUrl(i.config?.baseUrl ?? ""); setAuth(i.config?.authType ?? "BEARER"); setCred(EMPTY); setError(""); setResult(null); } }, [open]); // eslint-disable-line react-hooks/exhaustive-deps
  // After a success the page behind changes only now, because the button that opened this dialog disappears with it
  const onClose = () => { close(); if (step === "done") onChanged(); };
  const brand = sampApp(i.provider)!, h = HINT[i.provider], a = ABOUT[i.provider], stored = !!i.config?.hasCredentials, set = (k: keyof typeof EMPTY) => (e: { target: { value: string } }) => setCred({ ...cred, [k]: e.target.value });
  const given = { BEARER: cred.token, API_KEY: cred.apiKey, BASIC: cred.username && cred.password, OAUTH2: cred.clientId && cred.clientSecret }[auth];
  const ready = /^https?:\/\/.+/.test(url.trim()) && (!!given || (stored && auth === i.config?.authType));
  const go = async () => {
    setStep("testing"); setError("");
    // Shown long enough to be seen, also when the other server answers at once
    const seen = new Promise((r) => setTimeout(r, 900));
    try {
      const credentials = Object.fromEntries(Object.entries(cred).filter(([, v]) => v)), options = i.config?.options ?? {};
      await put(`/integrations/${i.provider}`, { baseUrl: url.trim(), authType: auth, enabled: true, endpoints: i.config?.endpoints ?? {}, options, ...(Object.keys(credentials).length ? { credentials } : {}) });
      const r = await post<Integration>(`/integrations/${i.provider}/test`); await seen;
      setResult(r); if (r.status === "CONNECTED") return setStep("done");
      setError(r.lastError ?? `${i.name} did not answer the test`); setStep("failed");
    } catch (e) { await seen; setError(errorText(e)); setStep("failed"); }
    onChanged();
  };
  const buttons = {
    about: <><Button variant="soft" onClick={onClose}>Not now</Button><Button onClick={() => setStep("details")}>Continue</Button></>,
    details: <><Button variant="soft" onClick={() => setStep("about")}>Back</Button><Button icon={<PlugZap className="size-4" />} disabled={!ready} onClick={go}>Connect and test</Button></>,
    testing: <Button variant="soft" onClick={onClose}>Close</Button>, done: <Button onClick={onClose}>Done</Button>,
    failed: <><Button variant="soft" onClick={onClose}>Close</Button><Button onClick={() => setStep("details")}>Change the details</Button></>,
  }[step];
  return (
    <Modal open={open} onClose={onClose} title={`Connect ${i.name}`} footer={buttons}>
      {["testing", "done", "failed"].includes(step) ? (
        <div className="space-y-6 py-4 text-center" aria-live="polite" data-step={step}>
          <div className={cx("mx-auto flex max-w-xs items-center gap-3", step === "failed" && "ih-shake")} key={step}>
            <AppLogo app="sampbidx" size={76} className={step === "done" ? "ih-burst" : ""} />
            <span className={cx("ih-wire", step === "done" && "done", step === "failed" && "failed")}>{step === "testing" && <><i /><i /></>}</span>
            <AppLogo app={i.provider} size={76} className={step === "done" ? "ih-burst" : ""} />
          </div>
          {step === "testing" && <div><p className="text-lg font-bold">Connecting…</p><p className="mt-1 text-sm muted">SampBidx signs in and waits for a real answer.</p></div>}
          {step === "done" && <div><svg viewBox="0 0 48 48" className="ih-check mx-auto mb-2 size-12" aria-hidden><circle cx="24" cy="24" r="22" fill="var(--ok)" opacity=".15" /><path d="M14 25 l7 7 l13 -15" fill="none" stroke="var(--ok)" strokeWidth="4" strokeLinecap="round" strokeLinejoin="round" /></svg><p className="text-lg font-bold">Connected</p><p className="mt-1 text-sm muted">The other application recognised the key and answered.</p>{result?.health?.organisation?.name && <p className="mt-2 text-sm"><span>Organisation there:</span> <b data-no-translate>{result.health.organisation.name}</b></p>}{result?.health?.sandbox && <p className="mt-2 text-sm font-semibold text-(--warn)">This is a test environment, not the live data.</p>}</div>}
          {step === "failed" && <div role="alert"><p className="text-lg font-bold text-(--bad)">Not connected</p><p className="mx-auto mt-1 max-w-sm break-words text-sm" data-no-translate>{error}</p><p className="mt-2 text-sm muted">Your details are kept, so you can correct them and try again.</p></div>}
        </div>
      ) : step === "about" ? (
        <div className="space-y-5">
          <div className="app-stage flex flex-wrap items-center gap-x-5 gap-y-3 rounded-(--radius-sm) border p-4" style={glowOf(brand)}><AppWordmark app={brand} height={72} /><p className="min-w-0 flex-1 basis-48 text-sm">{a.purpose}</p></div>
          <Explain app={i.provider} />
          <div className="grid gap-4 rounded-(--radius-sm) bg-(--surface-2) p-4 text-sm sm:grid-cols-2"><div><p className="mb-2 flex items-center gap-1.5 font-semibold"><ArrowDownToLine className="size-4" /><span>Arrives in SampBidx</span></p><Tags list={a.inbound} /></div><div><p className="mb-2 flex items-center gap-1.5 font-semibold"><ArrowUpFromLine className="size-4" /><span>Goes out</span></p><Tags list={a.outbound} /></div></div>
          <p className="flex items-start gap-2 text-xs muted"><Lock className="mt-0.5 size-3.5 shrink-0" /><span>The key is stored encrypted and never shown again. You can disconnect at any time, and nothing you received is deleted.</span></p>
        </div>
      ) : (
        <form className="space-y-4" onSubmit={(e) => { e.preventDefault(); if (ready) void go(); }}>
          <Field label="Address" hint={h.address}><Input type="url" autoFocus placeholder={h.example} value={url} onChange={(e) => setUrl(e.target.value)} /></Field>
          {i.provider !== "sampconnect" && <Field label="How SampBidx signs in"><Select value={auth} onChange={(e) => setAuth(e.target.value)}><option value="BEARER">Key (bearer token)</option><option value="API_KEY">API key (X-API-Key)</option><option value="BASIC">Username and password</option>{i.provider === "samptrek" && <option value="OAUTH2">OAuth 2.0</option>}</Select></Field>}
          {auth === "BEARER" && <Field label="Key" hint={stored ? "A key is stored. Leave empty to keep it." : h.token}><Input type="password" autoComplete="off" value={cred.token} onChange={set("token")} /></Field>}
          {auth === "API_KEY" && <Field label="API key" hint={stored ? "A key is stored. Leave empty to keep it." : undefined}><Input type="password" autoComplete="off" value={cred.apiKey} onChange={set("apiKey")} /></Field>}
          {auth === "BASIC" && <><Field label="Username"><Input autoComplete="off" value={cred.username} onChange={set("username")} /></Field><Field label="Password"><Input type="password" autoComplete="off" value={cred.password} onChange={set("password")} /></Field></>}
          {auth === "OAUTH2" && <><Field label="Client ID"><Input autoComplete="off" value={cred.clientId} onChange={set("clientId")} /></Field><Field label="Client secret"><Input type="password" autoComplete="off" value={cred.clientSecret} onChange={set("clientSecret")} /></Field><Field label="Scope (optional)"><Input autoComplete="off" value={cred.scope} onChange={set("scope")} /></Field></>}
          <button type="submit" hidden />
        </form>
      )}
    </Modal>
  );
}
