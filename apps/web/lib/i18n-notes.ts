/** Words of My Notes: its menu section and the notifications. Every language has every key. */
const KEYS = ["menu.notes", "menu.ntAll", "menu.ntShared", "menu.ntReminders", "menu.ntBin", "cat.notes", "n.note.reminder", "n.note.follow_up", "n.note.review", "n.note.expired", "n.note.shared"] as const;

const WORDS: Record<string, string[]> = {
  en: ["My Notes", "All Notes", "Shared Notes", "Note Reminders", "Archive & Recycle Bin", "My Notes", "Reminder: {title}", "Follow up: {title}", "Read this note again: {title}", "This note has reached its expiry date: {title}", "{from} shared a note with you: {title}"],
  hi: ["मेरे नोट्स", "सभी नोट्स", "साझा नोट्स", "नोट रिमाइंडर", "संग्रह और रीसायकल बिन", "मेरे नोट्स", "रिमाइंडर: {title}", "फ़ॉलो-अप करें: {title}", "यह नोट फिर से पढ़ें: {title}", "इस नोट की समाप्ति तिथि आ गई है: {title}", "{from} ने आपके साथ एक नोट साझा किया: {title}"],
  fr: ["Mes notes", "Toutes les notes", "Notes partagées", "Rappels de notes", "Archives et corbeille", "Mes notes", "Rappel : {title}", "Relance à faire : {title}", "Note à relire : {title}", "Cette note est arrivée à expiration : {title}", "{from} a partagé une note avec vous : {title}"],
  es: ["Mis notas", "Todas las notas", "Notas compartidas", "Recordatorios de notas", "Archivo y papelera", "Mis notas", "Recordatorio: {title}", "Hacer seguimiento: {title}", "Vuelva a leer esta nota: {title}", "Esta nota ha llegado a su fecha de caducidad: {title}", "{from} compartió una nota con usted: {title}"],
  ar: ["ملاحظاتي", "كل الملاحظات", "الملاحظات المشتركة", "تذكيرات الملاحظات", "الأرشيف وسلة المحذوفات", "ملاحظاتي", "تذكير: {title}", "متابعة: {title}", "أعد قراءة هذه الملاحظة: {title}", "بلغت هذه الملاحظة تاريخ انتهائها: {title}", "شارك {from} ملاحظة معك: {title}"],
  de: ["Meine Notizen", "Alle Notizen", "Geteilte Notizen", "Notiz-Erinnerungen", "Archiv & Papierkorb", "Meine Notizen", "Erinnerung: {title}", "Nachfassen: {title}", "Diese Notiz noch einmal lesen: {title}", "Diese Notiz hat ihr Ablaufdatum erreicht: {title}", "{from} hat eine Notiz mit Ihnen geteilt: {title}"],
};

export type NotesMenuKey = Extract<(typeof KEYS)[number], `menu.${string}`>;
export const NOTES_WORDS: Record<string, Record<string, string>> = Object.fromEntries(Object.entries(WORDS).map(([lang, w]) => [lang, Object.fromEntries(KEYS.map((k, i) => [k, w[i]]))]));
