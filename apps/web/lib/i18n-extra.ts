/** Keys added after the first release, merged into the main dictionaries. English first; other languages fall back to English. */
export const EXTRA: Record<string, Record<string, string>> = {
  en: { "nav.procurement": "Procurement", "nav.rateCards": "Rate cards", "n.procurement.vendor_update": "{ref}: {what}", "n.ratecard.expiring": "Rate card {name} expires on {date}" },
  hi: { "nav.procurement": "खरीद", "nav.rateCards": "रेट कार्ड", "n.procurement.vendor_update": "{ref}: {what}", "n.ratecard.expiring": "रेट कार्ड {name} की वैधता {date} को समाप्त होगी" },
  fr: { "nav.procurement": "Achats", "nav.rateCards": "Grilles tarifaires", "n.procurement.vendor_update": "{ref} : {what}", "n.ratecard.expiring": "La grille {name} expire le {date}" },
  es: { "nav.procurement": "Compras", "nav.rateCards": "Tarifarios", "n.procurement.vendor_update": "{ref}: {what}", "n.ratecard.expiring": "El tarifario {name} vence el {date}" },
  ar: { "nav.procurement": "المشتريات", "nav.rateCards": "جداول الأسعار", "n.procurement.vendor_update": "{ref}: {what}", "n.ratecard.expiring": "ينتهي جدول الأسعار {name} في {date}" },
  de: { "nav.procurement": "Einkauf", "nav.rateCards": "Preislisten", "n.procurement.vendor_update": "{ref}: {what}", "n.ratecard.expiring": "Preisliste {name} läuft am {date} ab" },
};
