"use client";
import { useT } from "@/lib/i18n";

/** The words of Quick Notes in every language of the application. */
const TEXT: Record<string, Record<string, string>> = {
  en: {
    title: "Quick Notes", new: "New note", all: "All notes", back: "Back to the note", close: "Close", move: "Move Quick Notes with the arrow keys", write: "Write a note. It is saved by itself.", note: "Note",
    search: "Search notes", empty: "Your notes appear here", private: "Only you can see your notes until you share one.", none: "No note contains these words", blank: "Empty note",
    saved: "Saved", saving: "Saving…", failed: "Sync failed. Trying again…", refused: "Not saved: {why}", loadFailed: "Your notes could not be loaded.", retry: "Try again", loading: "Loading your notes…",
    pin: "Keep at the top", unpin: "No longer keep at the top", copy: "Copy note", copied: "Copied", noCopy: "The browser did not allow copying", delete: "Delete note", deleted: "Note moved to the recycle bin", undo: "Undo", notDeleted: "The note could not be deleted. Try again.",
    both: "This note was also changed on another page. Both versions are kept.",
    syncing: "Syncing…", offline: "Offline – changes pending", name: "Title", minimise: "Minimise. The note stays open", larger: "Larger window", smaller: "Smaller window", openAll: "Open My Notes", openNote: "Open in My Notes", duplicate: "Duplicate note", duplicated: "This is the copy", soon: "{n} reminder soon", from: "Shared by {name}", addNote: "Add note",
  },
  hi: {
    title: "क्विक नोट्स", new: "नया नोट", all: "सभी नोट", back: "नोट पर वापस", close: "बंद करें", move: "एरो कुंजियों से क्विक नोट्स खिसकाएँ", write: "नोट लिखें। यह अपने आप सहेजा जाता है।", note: "नोट",
    search: "नोट खोजें", empty: "आपके नोट यहाँ दिखेंगे", private: "जब तक आप साझा न करें, आपके नोट केवल आप देखते हैं।", none: "किसी नोट में ये शब्द नहीं हैं", blank: "खाली नोट",
    saved: "सहेजा गया", saving: "सहेजा जा रहा है…", failed: "सिंक नहीं हुआ। फिर कोशिश हो रही है…", refused: "सहेजा नहीं गया: {why}", loadFailed: "आपके नोट लोड नहीं हो सके।", retry: "फिर कोशिश करें", loading: "आपके नोट लोड हो रहे हैं…",
    pin: "सबसे ऊपर रखें", unpin: "सबसे ऊपर से हटाएँ", copy: "नोट कॉपी करें", copied: "कॉपी हो गया", noCopy: "ब्राउज़र ने कॉपी की अनुमति नहीं दी", delete: "नोट हटाएँ", deleted: "नोट रीसायकल बिन में गया", undo: "वापस लाएँ", notDeleted: "नोट हटाया नहीं जा सका। फिर कोशिश करें।",
    both: "यह नोट किसी दूसरे पेज पर भी बदला गया था। दोनों रूप रखे गए हैं।",
    syncing: "सिंक हो रहा है…", offline: "ऑफ़लाइन – बदलाव बाकी हैं", name: "शीर्षक", minimise: "छोटा करें। नोट खुला रहता है", larger: "बड़ी विंडो", smaller: "छोटी विंडो", openAll: "मेरे नोट्स खोलें", openNote: "मेरे नोट्स में खोलें", duplicate: "नोट की प्रति बनाएँ", duplicated: "यह प्रति है", soon: "{n} रिमाइंडर जल्द", from: "{name} ने साझा किया", addNote: "नोट जोड़ें",
  },
  fr: {
    title: "Notes rapides", new: "Nouvelle note", all: "Toutes les notes", back: "Retour à la note", close: "Fermer", move: "Déplacer les notes avec les flèches", write: "Écrivez une note. Elle s'enregistre toute seule.", note: "Note",
    search: "Rechercher", empty: "Vos notes apparaissent ici", private: "Vous seul voyez vos notes tant que vous ne les partagez pas.", none: "Aucune note ne contient ces mots", blank: "Note vide",
    saved: "Enregistré", saving: "Enregistrement…", failed: "Échec de la synchronisation. Nouvel essai…", refused: "Non enregistré : {why}", loadFailed: "Vos notes n'ont pas pu être chargées.", retry: "Réessayer", loading: "Chargement de vos notes…",
    pin: "Garder en haut", unpin: "Ne plus garder en haut", copy: "Copier la note", copied: "Copié", noCopy: "Le navigateur n'a pas autorisé la copie", delete: "Supprimer la note", deleted: "Note mise dans la corbeille", undo: "Annuler", notDeleted: "La note n'a pas pu être supprimée. Réessayez.",
    both: "Cette note a aussi été modifiée sur une autre page. Les deux versions sont gardées.",
    syncing: "Synchronisation…", offline: "Hors ligne – modifications en attente", name: "Titre", minimise: "Réduire. La note reste ouverte", larger: "Fenêtre plus grande", smaller: "Fenêtre plus petite", openAll: "Ouvrir Mes notes", openNote: "Ouvrir dans Mes notes", duplicate: "Dupliquer la note", duplicated: "Voici la copie", soon: "{n} rappel bientôt", from: "Partagée par {name}", addNote: "Ajouter une note",
  },
  es: {
    title: "Notas rápidas", new: "Nueva nota", all: "Todas las notas", back: "Volver a la nota", close: "Cerrar", move: "Mover las notas con las flechas", write: "Escriba una nota. Se guarda sola.", note: "Nota",
    search: "Buscar notas", empty: "Sus notas aparecen aquí", private: "Solo usted ve sus notas hasta que comparta alguna.", none: "Ninguna nota contiene estas palabras", blank: "Nota vacía",
    saved: "Guardado", saving: "Guardando…", failed: "Error de sincronización. Reintentando…", refused: "No guardado: {why}", loadFailed: "No se pudieron cargar sus notas.", retry: "Reintentar", loading: "Cargando sus notas…",
    pin: "Mantener arriba", unpin: "No mantener arriba", copy: "Copiar la nota", copied: "Copiado", noCopy: "El navegador no permitió copiar", delete: "Eliminar la nota", deleted: "Nota movida a la papelera", undo: "Deshacer", notDeleted: "No se pudo eliminar la nota. Inténtelo de nuevo.",
    both: "Esta nota también se cambió en otra página. Se conservan las dos versiones.",
    syncing: "Sincronizando…", offline: "Sin conexión – cambios pendientes", name: "Título", minimise: "Minimizar. La nota sigue abierta", larger: "Ventana más grande", smaller: "Ventana más pequeña", openAll: "Abrir Mis notas", openNote: "Abrir en Mis notas", duplicate: "Duplicar la nota", duplicated: "Esta es la copia", soon: "{n} recordatorio pronto", from: "Compartida por {name}", addNote: "Añadir nota",
  },
  ar: {
    title: "ملاحظات سريعة", new: "ملاحظة جديدة", all: "كل الملاحظات", back: "العودة إلى الملاحظة", close: "إغلاق", move: "حرّك الملاحظات بمفاتيح الأسهم", write: "اكتب ملاحظة. تُحفظ تلقائيًا.", note: "ملاحظة",
    search: "ابحث في الملاحظات", empty: "تظهر ملاحظاتك هنا", private: "أنت وحدك ترى ملاحظاتك إلى أن تشاركها.", none: "لا توجد ملاحظة بهذه الكلمات", blank: "ملاحظة فارغة",
    saved: "تم الحفظ", saving: "جارٍ الحفظ…", failed: "فشلت المزامنة. تجري المحاولة مجددًا…", refused: "لم تُحفظ: {why}", loadFailed: "تعذّر تحميل ملاحظاتك.", retry: "حاول مجددًا", loading: "جارٍ تحميل ملاحظاتك…",
    pin: "إبقاء في الأعلى", unpin: "إلغاء الإبقاء في الأعلى", copy: "نسخ الملاحظة", copied: "تم النسخ", noCopy: "لم يسمح المتصفح بالنسخ", delete: "حذف الملاحظة", deleted: "نُقلت الملاحظة إلى سلة المحذوفات", undo: "تراجع", notDeleted: "تعذّر حذف الملاحظة. حاول مجددًا.",
    both: "عُدّلت هذه الملاحظة أيضًا في صفحة أخرى. تم الاحتفاظ بالنسختين.",
    syncing: "جارٍ المزامنة…", offline: "غير متصل – تغييرات معلّقة", name: "العنوان", minimise: "تصغير. تبقى الملاحظة مفتوحة", larger: "نافذة أكبر", smaller: "نافذة أصغر", openAll: "افتح ملاحظاتي الخاصة", openNote: "افتح في ملاحظاتي الخاصة", duplicate: "تكرار الملاحظة", duplicated: "هذه هي النسخة", soon: "{n} تذكير قريبًا", from: "شاركها {name}", addNote: "أضف ملاحظة",
  },
  de: {
    title: "Schnellnotizen", new: "Neue Notiz", all: "Alle Notizen", back: "Zurück zur Notiz", close: "Schließen", move: "Notizen mit den Pfeiltasten verschieben", write: "Notiz schreiben. Sie wird von selbst gespeichert.", note: "Notiz",
    search: "Notizen suchen", empty: "Hier erscheinen Ihre Notizen", private: "Nur Sie sehen Ihre Notizen, bis Sie eine teilen.", none: "Keine Notiz enthält diese Wörter", blank: "Leere Notiz",
    saved: "Gespeichert", saving: "Wird gespeichert…", failed: "Synchronisierung fehlgeschlagen. Neuer Versuch…", refused: "Nicht gespeichert: {why}", loadFailed: "Ihre Notizen konnten nicht geladen werden.", retry: "Erneut versuchen", loading: "Ihre Notizen werden geladen…",
    pin: "Oben halten", unpin: "Nicht mehr oben halten", copy: "Notiz kopieren", copied: "Kopiert", noCopy: "Der Browser hat das Kopieren nicht erlaubt", delete: "Notiz löschen", deleted: "Notiz in den Papierkorb gelegt", undo: "Rückgängig", notDeleted: "Die Notiz konnte nicht gelöscht werden. Versuchen Sie es erneut.",
    both: "Diese Notiz wurde auch auf einer anderen Seite geändert. Beide Fassungen bleiben erhalten.",
    syncing: "Wird synchronisiert…", offline: "Offline – Änderungen ausstehend", name: "Titel", minimise: "Verkleinern. Die Notiz bleibt offen", larger: "Größeres Fenster", smaller: "Kleineres Fenster", openAll: "Meine Notizen öffnen", openNote: "In Meine Notizen öffnen", duplicate: "Notiz duplizieren", duplicated: "Das ist die Kopie", soon: "{n} Erinnerung bald", from: "Geteilt von {name}", addNote: "Notiz hinzufügen",
  },
};

export function useNotesText() {
  const { lang, dir } = useT();
  const t = (key: string, params?: Record<string, string>) => (TEXT[lang]?.[key] ?? TEXT.en[key] ?? key).replace(/\{(\w+)\}/g, (_, k) => params?.[k] ?? "");
  return Object.assign(t, { lang, dir });
}
