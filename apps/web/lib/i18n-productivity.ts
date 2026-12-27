/** Words of Employee Productivity & Performance: its menu entry and pages, the Console entry and the notifications. Every language has every key. */
const KEYS = [
  "menu.productivity", "menu.myPerformance", "menu.pfOverview", "menu.pfCompare", "menu.pfReports", "menu.pfAlerts", "menu.pfDelays", "menu.pfAppraisals", "menu.pfHistory", "nav.employeePerformance",
  "n.bid.duty_given", "n.perf.delay_reported", "n.perf.delay_accepted", "n.perf.delay_declined", "n.perf.alert_own", "n.perf.alert_team", "n.perf.alert_many",
  "n.perf.appraisal_self", "n.perf.appraisal_reviewer", "n.perf.appraisal_review", "n.perf.appraisal_shared", "n.perf.appraisal_answered", "n.perf.feedback",
] as const;

const WORDS: Record<string, string[]> = {
  en: [
    "Productivity & Performance", "My performance", "Dashboard", "Comparison", "Reports", "Delay alerts", "Reasons for delays", "Appraisals", "History", "Employee performance",
    "{from} made you responsible for {duty} on {ref}: {title}", "{name} explained a delay on {ref}: {cause}", "Your reason for the delay on {ref} was accepted", "Your reason for the delay on {ref} was not accepted. {note}", "{what}: {ref}", "{name}: {what} ({ref})", "{what}: {count} new cases",
    "Please write your self-evaluation for {period}", "You are the reviewer of an appraisal for {period}", "{name} finished the self-evaluation for {period}. Your review is next", "{name} shared your appraisal for {period}", "{name} read the appraisal for {period}", "{name} wrote feedback for you",
  ],
  hi: [
    "उत्पादकता और प्रदर्शन", "मेरा प्रदर्शन", "डैशबोर्ड", "तुलना", "रिपोर्ट", "देरी के अलर्ट", "देरी के कारण", "मूल्यांकन", "इतिहास", "कर्मचारी प्रदर्शन",
    "{from} ने आपको {ref} पर {duty} की ज़िम्मेदारी दी: {title}", "{name} ने {ref} पर देरी का कारण बताया: {cause}", "{ref} पर देरी का आपका कारण स्वीकार किया गया", "{ref} पर देरी का आपका कारण स्वीकार नहीं किया गया। {note}", "{what}: {ref}", "{name}: {what} ({ref})", "{what}: {count} नए मामले",
    "कृपया {period} के लिए अपना स्व-मूल्यांकन लिखें", "आप {period} के एक मूल्यांकन के समीक्षक हैं", "{name} ने {period} का स्व-मूल्यांकन पूरा किया। अब आपकी समीक्षा बाकी है", "{name} ने {period} का आपका मूल्यांकन साझा किया", "{name} ने {period} का मूल्यांकन पढ़ लिया", "{name} ने आपके लिए प्रतिक्रिया लिखी",
  ],
  fr: [
    "Productivité et performance", "Ma performance", "Tableau de bord", "Comparaison", "Rapports", "Alertes de retard", "Motifs de retard", "Évaluations", "Historique", "Performance des employés",
    "{from} vous a confié {duty} sur {ref} : {title}", "{name} a expliqué un retard sur {ref} : {cause}", "Votre motif de retard sur {ref} a été accepté", "Votre motif de retard sur {ref} n’a pas été accepté. {note}", "{what} : {ref}", "{name} : {what} ({ref})", "{what} : {count} nouveaux cas",
    "Veuillez rédiger votre auto-évaluation pour {period}", "Vous êtes l’évaluateur d’une évaluation pour {period}", "{name} a terminé l’auto-évaluation pour {period}. À vous de rédiger l’évaluation", "{name} a partagé votre évaluation pour {period}", "{name} a lu l’évaluation pour {period}", "{name} vous a écrit un commentaire",
  ],
  es: [
    "Productividad y rendimiento", "Mi rendimiento", "Panel", "Comparación", "Informes", "Alertas de retraso", "Motivos de retraso", "Evaluaciones", "Historial", "Rendimiento de empleados",
    "{from} le encargó {duty} en {ref}: {title}", "{name} explicó un retraso en {ref}: {cause}", "Se aceptó su motivo del retraso en {ref}", "No se aceptó su motivo del retraso en {ref}. {note}", "{what}: {ref}", "{name}: {what} ({ref})", "{what}: {count} casos nuevos",
    "Escriba su autoevaluación de {period}", "Usted revisa una evaluación de {period}", "{name} terminó la autoevaluación de {period}. Ahora le toca su revisión", "{name} compartió su evaluación de {period}", "{name} leyó la evaluación de {period}", "{name} le escribió un comentario",
  ],
  ar: [
    "الإنتاجية والأداء", "أدائي", "لوحة المعلومات", "المقارنة", "التقارير", "تنبيهات التأخير", "أسباب التأخير", "التقييمات", "السجل", "أداء الموظفين",
    "كلّفك {from} بمسؤولية {duty} في {ref}: {title}", "أوضح {name} سبب التأخير في {ref}: {cause}", "قُبل سبب التأخير الذي قدمته في {ref}", "لم يُقبل سبب التأخير الذي قدمته في {ref}. {note}", "{what}: {ref}", "{name}: {what} ({ref})", "{what}: {count} حالات جديدة",
    "يرجى كتابة تقييمك الذاتي عن {period}", "أنت المراجع لتقييم عن {period}", "أنهى {name} التقييم الذاتي عن {period}. حان دور مراجعتك", "شارك {name} تقييمك عن {period}", "قرأ {name} التقييم عن {period}", "كتب لك {name} ملاحظات",
  ],
  de: [
    "Produktivität & Leistung", "Meine Leistung", "Übersicht", "Vergleich", "Berichte", "Hinweise auf Verzug", "Gründe für Verzug", "Beurteilungen", "Historie", "Leistung der Mitarbeiter",
    "{from} hat Ihnen {duty} bei {ref} übertragen: {title}", "{name} hat einen Verzug bei {ref} erklärt: {cause}", "Ihr Grund für den Verzug bei {ref} wurde angenommen", "Ihr Grund für den Verzug bei {ref} wurde nicht angenommen. {note}", "{what}: {ref}", "{name}: {what} ({ref})", "{what}: {count} neue Fälle",
    "Bitte schreiben Sie Ihre Selbsteinschätzung für {period}", "Sie prüfen eine Beurteilung für {period}", "{name} hat die Selbsteinschätzung für {period} abgeschlossen. Jetzt ist Ihre Beurteilung an der Reihe", "{name} hat Ihre Beurteilung für {period} geteilt", "{name} hat die Beurteilung für {period} gelesen", "{name} hat Ihnen eine Rückmeldung geschrieben",
  ],
};

export type ProductivityMenuKey = Extract<(typeof KEYS)[number], `menu.${string}`>;
export const PRODUCTIVITY_WORDS: Record<string, Record<string, string>> = Object.fromEntries(Object.entries(WORDS).map(([lang, w]) => [lang, Object.fromEntries(KEYS.map((k, i) => [k, w[i]]))]));
