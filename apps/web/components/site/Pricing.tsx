import { Check, Minus } from "lucide-react";
import type { SiteBundle, SitePlan } from "@sampbidx/core";
import { openHref } from "@/lib/site";
import { SiteLink } from "./parts";

const EVERY: Record<string, string> = { MONTHLY: "per month", QUARTERLY: "per quarter", ANNUAL: "per year" };
const cycle = (p: SitePlan) => EVERY[p.cycle] ?? (p.cycleDays ? `for ${p.cycleDays} days` : "");
const money = (n: number, c: string) => { try { return new Intl.NumberFormat("en", { style: "currency", currency: c, minimumFractionDigits: n % 1 ? 2 : 0 }).format(n); } catch { return `${c} ${n}`; } };
const count = (n: number | null, one: string, many: string) => (n === null ? null : `${n.toLocaleString("en")} ${n === 1 ? one : many}`);

const amount = (l: SitePlan["limits"][number]) => (l.value === null ? "No separate limit" : `${l.value.toLocaleString("en")}${l.unit ? ` ${l.unit}` : ""}`);

/** Every name, number and feature here comes from the plans, which the Master Samp Console or the Console Admin manages. Nothing is written by hand. */
export function PlanCards({ s }: { s: SiteBundle }) {
  const demo = s.settings.forms.demo === true && openHref(s, "/book-a-demo"), sales = s.settings.forms.sales === true && openHref(s, "/contact");
  if (!s.plans.length) return <div className="s-noplan"><div><h3>Let us find the plan that fits</h3><p>Tell us how many people work on bids and what you need. We answer with a plan and a price for your organisation.</p><div className="s-buttons">{sales && <SiteLink href="/contact?topic=sales" className="s-btn main">Contact sales</SiteLink>}{demo && <SiteLink href="/book-a-demo" className="s-btn soft">Book a demo</SiteLink>}</div></div></div>;
  return (
    <div className="s-plans" data-n={s.plans.length + (sales || demo ? 1 : 0)}>
      {s.plans.map((p) => {
        const now = p.price === null || p.priceText ? null : p.price * (1 - p.discount / 100), people = count(p.users, "person", "people"), room = count(p.storageGb, "GB storage", "GB storage");
        return (
          <article key={p.id} className={p.highlight ? "best" : ""}>{p.highlight && <span className="tag">Recommended</span>}
            <h3>{p.name}</h3>{p.description && <p>{p.description}</p>}
            <div className="price">{now === null ? <b className="ask">{p.priceText || "On request"}</b> : now === 0 ? <b>Free</b> : <><b>{money(now, p.currency)}</b><span>{cycle(p)}</span></>}{p.discount > 0 && now !== null && p.price !== null && p.price > 0 && <small><s>{money(p.price, p.currency)}</s> {p.discount}% off</small>}</div>
            <ul>{p.points.map((t) => <li key={t}><Check aria-hidden />{t}</li>)}{people && <li><Check aria-hidden />{people}</li>}{room && <li><Check aria-hidden />{room}</li>}<li><Check aria-hidden />{p.features.length} features</li>{p.trialDays > 0 && <li><Check aria-hidden />Trial of {p.trialDays} days</li>}</ul>
            {p.signup && openHref(s, "/signup") ? <SiteLink href="/signup" className="s-btn main">{String(s.settings.buttons.signup)}</SiteLink> : sales ? <SiteLink href="/contact?topic=sales" className={`s-btn ${p.highlight ? "main" : "soft"}`}>Contact sales</SiteLink> : null}
          </article>
        );
      })}
      {(sales || demo) && <article className="talk"><h3>Need something else?</h3><p>More people, more storage or other features: tell us how you work and we make a plan for you.</p>{sales && <SiteLink href="/contact?topic=sales" className="s-btn main">Contact sales</SiteLink>}{demo && <SiteLink href="/book-a-demo" className="s-btn soft">Book a demo</SiteLink>}</article>}
    </div>
  );
}
export function PlanTable({ s }: { s: SiteBundle }) {
  if (!s.plans.length) return null;
  const row = (name: string, f: (p: SitePlan) => string) => <tr><th scope="row">{name}</th>{s.plans.map((p) => <td key={p.id}>{f(p)}</td>)}</tr>;
  return (
    <div className="s-table" tabIndex={0} role="region" aria-label="Comparison of the plans"><table>
      <thead><tr><th scope="col">What is included</th>{s.plans.map((p) => <th key={p.id} scope="col">{p.name}</th>)}</tr></thead>
      <tbody>{s.plans[0].limits.map((l, i) => <tr key={l.name}><th scope="row">{l.name}</th>{s.plans.map((p) => <td key={p.id}>{amount(p.limits[i])}</td>)}</tr>)}{row("Billing", (p) => (p.priceText ? "By agreement" : p.price === 0 ? "None" : cycle(p) || "By agreement"))}{row("Trial", (p) => (p.trialDays ? `${p.trialDays} days` : "None"))}</tbody>
      {s.modules.map((m) => <tbody key={m.name}><tr className="grp"><th scope="colgroup" colSpan={s.plans.length + 1}>{m.name}</th></tr>{m.features.map((f) => <tr key={f.key}><th scope="row">{f.name}<small>{f.text}</small></th>{s.plans.map((p) => <td key={p.id}>{p.features.includes(f.key) ? <Check className="yes" aria-label="Included" /> : <Minus className="no" aria-label="Not included" />}</td>)}</tr>)}</tbody>)}
    </table>{s.modules.length > 3 && <label className="s-btn soft all"><input type="checkbox" />Show every feature</label>}</div>
  );
}
