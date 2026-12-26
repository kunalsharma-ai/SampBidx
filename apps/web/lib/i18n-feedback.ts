/** Words of the Feedback Centre: its menu entries, the Console entry and the notifications. Every language has every key. */
const KEYS = [
  "menu.feedback", "menu.fbMine", "menu.fbDesk", "nav.feedback", "cat.feedback",
  "n.feedback.submitted", "n.feedback.acknowledged", "n.feedback.assigned", "n.feedback.status", "n.feedback.info", "n.feedback.reply", "n.feedback.resolved", "n.feedback.closed", "n.feedback.received", "n.feedback.answered", "n.feedback.responsible", "n.feedback.note",
] as const;

const WORDS: Record<string, string[]> = {
  en: [
    "Feedback & Suggestions", "My Feedback", "Manage Feedback", "Feedback & Suggestions", "Feedback & suggestions",
    "We received your feedback {ref}: {title}", "Your feedback {ref} was read by our team", "Somebody is now responsible for your feedback {ref}", "Your feedback {ref} is now: {status}", "We have a question about your feedback {ref}", "New answer to your feedback {ref}", "Your feedback {ref} was resolved", "Your feedback {ref} is now: {status}", "New feedback {ref} ({category}): {title}", "New message on feedback {ref}", "Feedback {ref} was assigned to you: {title}", "{text}",
  ],
  hi: [
    "फ़ीडबैक और सुझाव", "मेरा फ़ीडबैक", "फ़ीडबैक प्रबंधन", "फ़ीडबैक और सुझाव", "फ़ीडबैक और सुझाव",
    "हमें आपका फ़ीडबैक {ref} मिला: {title}", "हमारी टीम ने आपका फ़ीडबैक {ref} पढ़ लिया", "आपके फ़ीडबैक {ref} की ज़िम्मेदारी अब किसी को दी गई है", "आपके फ़ीडबैक {ref} की स्थिति अब: {status}", "आपके फ़ीडबैक {ref} के बारे में हमारा एक सवाल है", "आपके फ़ीडबैक {ref} पर नया उत्तर", "आपका फ़ीडबैक {ref} हल हो गया", "आपके फ़ीडबैक {ref} की स्थिति अब: {status}", "नया फ़ीडबैक {ref} ({category}): {title}", "फ़ीडबैक {ref} पर नया संदेश", "फ़ीडबैक {ref} आपको सौंपा गया: {title}", "{text}",
  ],
  fr: [
    "Avis et suggestions", "Mes avis", "Gérer les avis", "Avis et suggestions", "Avis et suggestions",
    "Nous avons reçu votre avis {ref} : {title}", "Notre équipe a lu votre avis {ref}", "Une personne est désormais responsable de votre avis {ref}", "Votre avis {ref} est maintenant : {status}", "Nous avons une question sur votre avis {ref}", "Nouvelle réponse à votre avis {ref}", "Votre avis {ref} a été résolu", "Votre avis {ref} est maintenant : {status}", "Nouvel avis {ref} ({category}) : {title}", "Nouveau message sur l'avis {ref}", "L'avis {ref} vous a été attribué : {title}", "{text}",
  ],
  es: [
    "Opiniones y sugerencias", "Mis opiniones", "Gestionar opiniones", "Opiniones y sugerencias", "Opiniones y sugerencias",
    "Hemos recibido su opinión {ref}: {title}", "Nuestro equipo ha leído su opinión {ref}", "Ya hay una persona responsable de su opinión {ref}", "Su opinión {ref} está ahora: {status}", "Tenemos una pregunta sobre su opinión {ref}", "Nueva respuesta a su opinión {ref}", "Su opinión {ref} se ha resuelto", "Su opinión {ref} está ahora: {status}", "Nueva opinión {ref} ({category}): {title}", "Nuevo mensaje en la opinión {ref}", "Se le ha asignado la opinión {ref}: {title}", "{text}",
  ],
  ar: [
    "الملاحظات والاقتراحات", "ملاحظاتي", "إدارة الملاحظات", "الملاحظات والاقتراحات", "الملاحظات والاقتراحات",
    "استلمنا ملاحظتك {ref}: {title}", "قرأ فريقنا ملاحظتك {ref}", "أصبح هناك شخص مسؤول عن ملاحظتك {ref}", "حالة ملاحظتك {ref} الآن: {status}", "لدينا سؤال حول ملاحظتك {ref}", "رد جديد على ملاحظتك {ref}", "تم حل ملاحظتك {ref}", "حالة ملاحظتك {ref} الآن: {status}", "ملاحظة جديدة {ref} ({category}): {title}", "رسالة جديدة على الملاحظة {ref}", "أُسندت إليك الملاحظة {ref}: {title}", "{text}",
  ],
  de: [
    "Feedback & Vorschläge", "Mein Feedback", "Feedback verwalten", "Feedback & Vorschläge", "Feedback & Vorschläge",
    "Wir haben Ihr Feedback {ref} erhalten: {title}", "Unser Team hat Ihr Feedback {ref} gelesen", "Jemand kümmert sich jetzt um Ihr Feedback {ref}", "Ihr Feedback {ref} ist jetzt: {status}", "Wir haben eine Frage zu Ihrem Feedback {ref}", "Neue Antwort auf Ihr Feedback {ref}", "Ihr Feedback {ref} wurde gelöst", "Ihr Feedback {ref} ist jetzt: {status}", "Neues Feedback {ref} ({category}): {title}", "Neue Nachricht zu Feedback {ref}", "Feedback {ref} wurde Ihnen zugewiesen: {title}", "{text}",
  ],
};

export type FeedbackMenuKey = Extract<(typeof KEYS)[number], `menu.${string}`>;
export const FEEDBACK_WORDS: Record<string, Record<string, string>> = Object.fromEntries(Object.entries(WORDS).map(([lang, w]) => [lang, Object.fromEntries(KEYS.map((k, i) => [k, w[i]]))]));
