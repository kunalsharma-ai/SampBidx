/** Words of the Workflow & Process Guide: its menu section and the notifications. Every language has every key. */
const KEYS = [
  "menu.guide", "menu.gdOrganisation", "menu.gdHow", "menu.gdWorkflow", "menu.gdFollow", "menu.gdPeople", "menu.gdRoles", "menu.gdCoordination", "menu.gdJourney", "menu.gdWork", "menu.gdAnalytics", "menu.gdStart", "menu.gdSettings",
  "n.process.confirm", "n.process.approved", "n.process.returned", "n.process.late", "n.process.moved",
] as const;

const WORDS: Record<string, string[]> = {
  en: [
    "Workflow & Process Guide", "Organization overview", "How SampBidx works", "RFQ to project workflow", "Follow a bid", "Organization live map", "Roles & responsibilities", "Team coordination", "My work journey", "Where is my work?", "Workflow analytics", "Getting started", "Workflow settings",
    "{name} asks you to approve the stage {stage} of {ref}", "{name} approved the stage {stage} of {ref}", "{name} returned the stage {stage} of {ref}: {reason}", "{stage} of {ref} is more than {hours} hours over its time limit", "{ref} now follows another version of the process: {reason}",
  ],
  hi: [
    "वर्कफ़्लो और प्रक्रिया गाइड", "संगठन का परिचय", "SampBidx कैसे काम करता है", "RFQ से प्रोजेक्ट तक", "बिड को ट्रैक करें", "संगठन का लाइव मानचित्र", "भूमिकाएँ और ज़िम्मेदारियाँ", "टीम समन्वय", "मेरी कार्य यात्रा", "मेरा काम कहाँ है?", "वर्कफ़्लो विश्लेषण", "शुरुआत करें", "वर्कफ़्लो सेटिंग",
    "{name} चाहते हैं कि आप {ref} का चरण {stage} स्वीकृत करें", "{name} ने {ref} का चरण {stage} स्वीकृत किया", "{name} ने {ref} का चरण {stage} लौटाया: {reason}", "{ref} का चरण {stage} अपनी समय सीमा से {hours} घंटे से अधिक आगे है", "{ref} अब प्रक्रिया के दूसरे संस्करण पर चलता है: {reason}",
  ],
  fr: [
    "Guide des processus", "Présentation de l'organisation", "Comment fonctionne SampBidx", "De la demande au projet", "Suivre une offre", "Carte de l'organisation en direct", "Rôles et responsabilités", "Coordination de l'équipe", "Mon parcours de travail", "Où en est mon travail ?", "Analyse des processus", "Premiers pas", "Réglages du processus",
    "{name} vous demande de valider l'étape {stage} de {ref}", "{name} a validé l'étape {stage} de {ref}", "{name} a renvoyé l'étape {stage} de {ref} : {reason}", "{stage} de {ref} dépasse son délai de plus de {hours} heures", "{ref} suit désormais une autre version du processus : {reason}",
  ],
  es: [
    "Guía de procesos", "La organización", "Cómo funciona SampBidx", "De la solicitud al proyecto", "Seguir una oferta", "Mapa en vivo de la organización", "Funciones y responsabilidades", "Coordinación del equipo", "Mi recorrido de trabajo", "¿Dónde está mi trabajo?", "Análisis del proceso", "Primeros pasos", "Ajustes del proceso",
    "{name} le pide que apruebe la etapa {stage} de {ref}", "{name} aprobó la etapa {stage} de {ref}", "{name} devolvió la etapa {stage} de {ref}: {reason}", "{stage} de {ref} supera su plazo en más de {hours} horas", "{ref} sigue ahora otra versión del proceso: {reason}",
  ],
  ar: [
    "دليل سير العمل والإجراءات", "نظرة عامة على المؤسسة", "كيف يعمل SampBidx", "من الطلب إلى المشروع", "تتبّع عرض", "الخريطة الحية للمؤسسة", "الأدوار والمسؤوليات", "تنسيق الفريق", "رحلة عملي", "أين عملي؟", "تحليلات سير العمل", "البدء", "إعدادات سير العمل",
    "يطلب منك {name} الموافقة على المرحلة {stage} من {ref}", "وافق {name} على المرحلة {stage} من {ref}", "أعاد {name} المرحلة {stage} من {ref}: {reason}", "تجاوزت المرحلة {stage} من {ref} مهلتها بأكثر من {hours} ساعة", "يتبع {ref} الآن إصدارًا آخر من الإجراء: {reason}",
  ],
  de: [
    "Ablauf- und Prozessleitfaden", "Die Organisation im Überblick", "So funktioniert SampBidx", "Von der Anfrage zum Projekt", "Ein Angebot verfolgen", "Live-Karte der Organisation", "Rollen und Zuständigkeiten", "Zusammenarbeit im Team", "Mein Arbeitsweg", "Wo ist meine Arbeit?", "Auswertung der Abläufe", "Erste Schritte", "Ablauf einstellen",
    "{name} bittet Sie, die Stufe {stage} von {ref} freizugeben", "{name} hat die Stufe {stage} von {ref} freigegeben", "{name} hat die Stufe {stage} von {ref} zurückgegeben: {reason}", "{stage} von {ref} liegt mehr als {hours} Stunden über der Zeitgrenze", "{ref} folgt jetzt einer anderen Version des Ablaufs: {reason}",
  ],
};

export type GuideMenuKey = Extract<(typeof KEYS)[number], `menu.${string}`>;
export const GUIDE_WORDS: Record<string, Record<string, string>> = Object.fromEntries(Object.entries(WORDS).map(([lang, w]) => [lang, Object.fromEntries(KEYS.map((k, i) => [k, w[i]]))]));
