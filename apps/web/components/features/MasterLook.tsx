import { AtSign, BadgeCheck, Clock, Landmark, Map as MapIcon, Banknote, Boxes, Briefcase, Coins, Building2, CalendarClock, Database, Factory, FileCheck2, FolderKanban, Globe2, Handshake, IdCard, Languages, MapPin, Microscope, Network, PackageOpen, Target, Timer, Truck, UserPlus, Users, UsersRound, type LucideIcon } from "lucide-react";

/** Icon and colour of every Master Data list. The same pair is used on fields, in dropdowns and on the Master Data page. */
const LOOKS: Record<string, [LucideIcon, string]> = {
  industries: [Factory, "#6d4aff"], businessCategories: [Boxes, "#0ea5e9"], companyTypes: [Building2, "#d9480f"], companySizes: [UsersRound, "#0d9488"], departments: [Network, "#db2777"], designations: [IdCard, "#4f46e5"],
  paymentTerms: [Banknote, "#15803d"], currencies: [Coins, "#ca8a04"], engagementTypes: [Handshake, "#b45309"], vendorTypes: [Truck, "#0369a1"], countries: [Globe2, "#0284c7"], states: [MapIcon, "#16a34a"], cities: [Landmark, "#e8590c"], timeZones: [Clock, "#7048e8"], emailPatterns: [AtSign, "#c2255c"],
  languages: [Languages, "#7c3aed"], projectCategories: [FolderKanban, "#c2410c"], methodologies: [Microscope, "#0891b2"], audiences: [Target, "#e11d48"], settings: [MapPin, "#059669"], recruitment: [UserPlus, "#9333ea"], incentives: [BadgeCheck, "#ca8a04"],
  deliverables: [FileCheck2, "#2563eb"], ages: [CalendarClock, "#be185d"], genders: [Users, "#0f766e"], durations: [Timer, "#a16207"], timelines: [CalendarClock, "#1d4ed8"], products: [PackageOpen, "#ea580c"],
};
export const masterLook = (key: string) => { const [Icon, tone] = LOOKS[key] ?? [Database, "#4f46e5"]; return { Icon, tone }; };
/** Sections of the Master Data page. A list that is not named here is shown under the last one. */
export const MASTER_GROUPS: { title: string; icon: LucideIcon; keys: string[] }[] = [
  { title: "Clients, vendors and contacts", icon: Building2, keys: ["industries", "businessCategories", "companyTypes", "companySizes", "departments", "designations", "paymentTerms", "currencies", "engagementTypes", "vendorTypes", "emailPatterns"] },
  { title: "Places", icon: Globe2, keys: ["countries", "states", "cities", "timeZones"] },
  { title: "Bids and projects", icon: Briefcase, keys: [] },
];
