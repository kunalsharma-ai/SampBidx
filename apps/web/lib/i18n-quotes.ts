/** Words of Vendor Quotations & Pricing Analysis in the menu. Every language has every key. */
const KEYS = ["menu.vendorQuotes"] as const;
const WORDS: Record<string, string[]> = { en: ["Vendor Quotations & Pricing Analysis"], hi: ["वेंडर कोटेशन और मूल्य विश्लेषण"], fr: ["Devis fournisseurs et analyse des prix"], es: ["Cotizaciones de proveedores y análisis de precios"], ar: ["عروض أسعار الموردين وتحليلها"], de: ["Lieferantenangebote & Preisanalyse"] };

export type QuotesMenuKey = (typeof KEYS)[number];
export const QUOTES_WORDS: Record<string, Record<string, string>> = Object.fromEntries(Object.entries(WORDS).map(([lang, w]) => [lang, Object.fromEntries(KEYS.map((k, i) => [k, w[i]]))]));
