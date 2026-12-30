/** Words of Capture & Record: its menu entry and the notification. Every language has every key. */
const KEYS = ["menu.captures", "nav.captures", "cat.captures", "n.capture.opened"] as const;
const WORDS: Record<string, string[]> = {
  en: ["Capture History", "Capture & Record", "Screenshots & Recordings", "Your link was opened for the first time: {title}"],
  hi: ["कैप्चर इतिहास", "कैप्चर और रिकॉर्ड", "स्क्रीनशॉट और रिकॉर्डिंग", "आपका लिंक पहली बार खोला गया: {title}"],
  fr: ["Historique des captures", "Capture et enregistrement", "Captures et enregistrements", "Votre lien a été ouvert pour la première fois : {title}"],
  es: ["Historial de capturas", "Captura y grabación", "Capturas y grabaciones", "Su enlace se abrió por primera vez: {title}"],
  ar: ["سجل اللقطات", "الالتقاط والتسجيل", "لقطات وتسجيلات الشاشة", "فُتح رابطك للمرة الأولى: {title}"],
  de: ["Aufnahmeverlauf", "Aufnehmen & Aufzeichnen", "Screenshots & Aufzeichnungen", "Ihr Link wurde zum ersten Mal geöffnet: {title}"],
};
export type CaptureMenuKey = Extract<(typeof KEYS)[number], `menu.${string}`>;
export const CAPTURE_WORDS: Record<string, Record<string, string>> = Object.fromEntries(Object.entries(WORDS).map(([lang, w]) => [lang, Object.fromEntries(KEYS.map((k, i) => [k, w[i]]))]));
