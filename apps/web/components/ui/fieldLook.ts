import { AlarmClock, AtSign, BadgeCheck, BadgePercent, Banknote, BellRing, Boxes, Building2, CalendarDays, CircleDot, ClipboardList, Clock, Factory, FileText, Flag, FolderKanban, Gauge, Globe2, Hash, Heading, Heart, IdCard, Image as ImageIcon, KeyRound, Landmark, Languages, Layers, Link2, ListChecks, Lock, Mail, Map as MapIcon, MapPin, MessageSquareText, Microscope, Network, Paintbrush, Paperclip, Phone, Send, Server, Settings2, ShieldCheck, SlidersHorizontal, Star, Target, TextCursorInput, Timer, TrendingUp, Truck, Type, UserRound, UsersRound, Wallet, type LucideIcon } from "lucide-react";

/**
 * Icon and colour of a field, found from its label, so that a phone number, a country or a deadline
 * looks the same in every form. The first match wins: narrow words stand before wide ones.
 */
const LOOKS: [RegExp, LucideIcon, string][] = [
  [/attach|upload|\bfiles?\b|document/, Paperclip, "#0891b2"], [/logo|picture|image|banner/, ImageIcon, "#db2777"],
  [/password|authenticator|code from|digit code|setup code|invitation code/, Lock, "#7c3aed"], [/secret|api key|token|signing|client id|\bkey\b|tenant/, KeyRound, "#7c3aed"],
  [/e-?mail|reply-to|\bcc\b|\bbcc\b|recipient|sender|^to$|send to|sent to|sent from/, Mail, "#2563eb"], [/phone|mobile|whatsapp/, Phone, "#0d9488"], [/website|url|web address|link|address of the form|sign-in address/, Link2, "#0284c7"], [/username|sign-in/, AtSign, "#2563eb"],
  [/time zone|timezone/, Clock, "#7048e8"], [/holiday|working days|\bdate\b|valid from|valid to|valid until|until$|deadline|due|day of|expires|trial ends|follow-up date|^when$|^from$|starts?$|ends?$/, CalendarDays, "#ea580c"], [/remind|escalat|notify|tell/, BellRing, "#d97706"], [/tat|timeout|duration|hours?|minutes|loi|time|every|wait|grace|days/, Timer, "#ea580c"],
  [/countr|region|markets/, Globe2, "#0284c7"], [/state|province/, MapIcon, "#16a34a"], [/city/, Landmark, "#e8590c"], [/address|location|place/, MapPin, "#16a34a"], [/language/, Languages, "#7c3aed"],
  [/discount|margin|percent|%|\bir\b|contingency|tax/, BadgePercent, "#15803d"], [/payment|invoice|billing|terms/, Banknote, "#15803d"], [/currency|price|cost|budget|fee|amount|value|cpi/, Wallet, "#15803d"],
  [/industr|speciali/, Factory, "#6d4aff"], [/company size|panel size|people|members|users|participants|gender|age/, UsersRound, "#0d9488"], [/vendor|supplier/, Truck, "#0369a1"], [/company|client|party|organi[sz]ation|competitor|relationship/, Building2, "#4f46e5"],
  [/department|team|workspace|looks after/, Network, "#db2777"], [/designation|job title|role|employee id/, IdCard, "#4f46e5"], [/contact|person|name$|full name|assign|manager|who /, UserRound, "#db2777"],
  [/methodolog|service|study/, Microscope, "#0891b2"], [/audience|target|sample|completes|feasib/, Target, "#e11d48"], [/categor|group|segment|folder|kind|type|class/, FolderKanban, "#c2410c"], [/priority|urgen/, Flag, "#dc2626"], [/status|stage|availab|enabled|mode/, CircleDot, "#0d9488"], [/risk|policy|access|permission|protected|encryption|authentication/, ShieldCheck, "#7c3aed"],
  [/score|rating|rank|quality|performance/, Star, "#ca8a04"], [/capacity|limit|storage|maximum|minimum|per (day|minute|month)/, Gauge, "#0891b2"], [/host|port|server|endpoint|webhook|provider|connection/, Server, "#475569"], [/colou?r|design|theme|font|animation|effect|layout|align|button|style/, Paintbrush, "#db2777"],
  [/subject|title|headline|heading|header|footer/, Heading, "#4f46e5"], [/message|remarks?|comment|note|reason|question|answer|feedback|what /, MessageSquareText, "#d97706"], [/description|summary|scope|details|text|brief|assumption|clause|analysis|html|signature/, FileText, "#4f46e5"],
  [/deliver|submission|send/, Send, "#2563eb"], [/number|reference|\bid\b|sku|code|ref/, Hash, "#475569"], [/report|format|columns|rows|sort|period|frequency/, ClipboardList, "#4f46e5"], [/show|display|look at/, SlidersHorizontal, "#475569"], [/plan|subscription|cycle/, Layers, "#7c3aed"], [/tags|icon|social/, Heart, "#db2777"], [/unit|product|quantity|size/, Boxes, "#ea580c"], [/outcome|result|action|next/, ListChecks, "#0d9488"], [/label|field|input/, TextCursorInput, "#475569"], [/won|bid|project/, TrendingUp, "#6d4aff"], [/remind/, AlarmClock, "#d97706"], [/approval|confirm|review|check/, BadgeCheck, "#0d9488"], [/setting|rule|option/, Settings2, "#475569"],
];
const found = new Map<string, { Icon: LucideIcon; tone: string }>();
export function fieldLook(label: string) {
  let x = found.get(label);
  if (!x) { const l = label.toLowerCase(), hit = LOOKS.find(([r]) => r.test(l)); x = { Icon: hit?.[1] ?? Type, tone: hit?.[2] ?? "#4f46e5" }; found.set(label, x); }
  return x;
}
