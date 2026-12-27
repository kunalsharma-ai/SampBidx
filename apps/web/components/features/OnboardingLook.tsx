"use client";
import { Banknote, Building2, FileCheck2, FolderUp, Landmark, MapPin, PackageOpen, ShieldCheck, Target, UserRound, type LucideIcon } from "lucide-react";
import { CLIENT_FORM, VENDOR_FORM, type OnboardingField, type OnboardingKind } from "@sampbidx/core";

export interface FormStep { key: string; title: string; head: string; text: string; Icon: LucideIcon; tone: string; fields: OnboardingField[] }
type Look = Omit<FormStep, "fields" | "key">;
const COMPANY: Look = { title: "Company", head: "Tell us about your company", text: "The basics first. The next steps are just as short.", Icon: Building2, tone: "#6d4aff" };
const PLACE: Look = { title: "Location", head: "Where can we find you?", text: "Choose the city first if you like. The rest of the address follows.", Icon: MapPin, tone: "#0284c7" };
const TAX: Look = { title: "Registration", head: "Registration and tax", text: "Fill in what applies to your country and leave the rest empty.", Icon: ShieldCheck, tone: "#0d9488" };
const LOOKS: Record<string, Look> = {
  contact: { title: "Contact", head: "Who should we talk to?", text: "This person receives our first message.", Icon: UserRound, tone: "#db2777" },
  commercial: { title: "Billing", head: "How shall we work together?", text: "Your currency and how you like to be billed.", Icon: Banknote, tone: "#15803d" },
  business: { title: "Your needs", head: "What can we do for you?", text: "Pick the services you have in mind. A rough idea is fine.", Icon: Target, tone: "#ea580c" },
  service: { title: "Services", head: "What do you offer?", text: "Your services and the countries you cover.", Icon: PackageOpen, tone: "#ea580c" },
"commercial:VENDOR": { title: "Prices and bank", head: "Prices and payment", text: "How you charge, and where we send payments.", Icon: Landmark, tone: "#15803d" },
};
export const DOCUMENTS: Look = { title: "Documents", head: "Anything to attach?", text: "PDF, Word, Excel or images up to 8 MB each.", Icon: FolderUp, tone: "#4f46e5" };
export const REVIEW: Look = { title: "Review", head: "Does everything look right?", text: "Click a part to change it.", Icon: FileCheck2, tone: "#15803d" };

const PLACE_KEYS = ["country", "state", "city", "pinCode", "timeZone", "registeredAddress", "billingAddress", "operatingAddress"], TAX_KEYS = ["registrationNumber", "gstin", "pan", "cin", "yearEstablished"];
/** The sections of the form definition as short steps. The long company section becomes three; fields and their keys stay the same. */
export function formSteps(kind: OnboardingKind): FormStep[] {
  return (kind === "CLIENT" ? CLIENT_FORM : VENDOR_FORM).flatMap((s): FormStep[] => {
    if (s.key !== "company") return [{ key: s.key, ...(LOOKS[`${s.key}:${kind}`] ?? LOOKS[s.key] ?? { title: s.title, head: s.title, text: "", Icon: PackageOpen, tone: "#4f46e5" }), fields: s.fields }];
    const place = PLACE_KEYS.map((k) => s.fields.find((f) => f.key === k)).filter((f) => !!f), tax = s.fields.filter((f) => TAX_KEYS.includes(f.key));
    return [{ key: "company", ...COMPANY, fields: s.fields.filter((f) => !place.includes(f) && !tax.includes(f)) }, { key: "place", ...PLACE, fields: place }, ...(tax.length ? [{ key: "tax", ...TAX, fields: tax }] : [])];
  });
}
