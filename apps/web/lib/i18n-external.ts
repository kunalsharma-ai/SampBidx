/** Words of External Workspace Management: its menu section and the notifications. Every language has every key. */
const KEYS = [
  "menu.external", "menu.exOverview", "menu.exClients", "menu.exVendors", "menu.exReleases",
  "n.external.rfq", "n.external.message", "n.external.release_asked", "n.external.release_decided", "n.external.award_acknowledged",
] as const;

const WORDS: Record<string, string[]> = {
  en: [
    "External Workspace Management", "Workspaces overview", "Client Workspace Management", "Vendor Workspace Management", "Approve and release",
    "{company} sent the request {ref} from the Client Workspace: {title}", "{name} ({company}) wrote a message in the workspace", "{name} asks you to release {ref} for {company}", "{ref} for {company} was {decision}", "{company} confirmed the awarded project {ref}",
  ],
  hi: [
    "बाहरी वर्कस्पेस प्रबंधन", "वर्कस्पेस का परिचय", "क्लाइंट वर्कस्पेस प्रबंधन", "वेंडर वर्कस्पेस प्रबंधन", "स्वीकृत करें और भेजें",
    "{company} ने क्लाइंट वर्कस्पेस से अनुरोध {ref} भेजा: {title}", "{name} ({company}) ने वर्कस्पेस में संदेश लिखा", "{name} चाहते हैं कि आप {company} के लिए {ref} जारी करें", "{company} के लिए {ref} पर निर्णय हो गया है", "{company} ने दिए गए प्रोजेक्ट {ref} की पुष्टि की",
  ],
  fr: [
    "Gestion des espaces externes", "Vue d'ensemble des espaces", "Gestion des espaces clients", "Gestion des espaces fournisseurs", "Valider et publier",
    "{company} a envoyé la demande {ref} depuis l'espace client : {title}", "{name} ({company}) a écrit un message dans l'espace", "{name} vous demande de publier {ref} pour {company}", "Une décision a été prise pour {ref} ({company})", "{company} a confirmé le projet attribué {ref}",
  ],
  es: [
    "Gestión de espacios externos", "Resumen de los espacios", "Gestión de espacios de clientes", "Gestión de espacios de proveedores", "Aprobar y publicar",
    "{company} envió la solicitud {ref} desde el espacio de cliente: {title}", "{name} ({company}) escribió un mensaje en el espacio", "{name} le pide que publique {ref} para {company}", "Hay una decisión sobre {ref} para {company}", "{company} confirmó el proyecto adjudicado {ref}",
  ],
  ar: [
    "إدارة مساحات العمل الخارجية", "نظرة عامة على المساحات", "إدارة مساحات العملاء", "إدارة مساحات الموردين", "الموافقة والإصدار",
    "أرسلت {company} الطلب {ref} من مساحة العميل: {title}", "كتب {name} ({company}) رسالة في مساحة العمل", "يطلب منك {name} إصدار {ref} إلى {company}", "صدر قرار بشأن {ref} الخاص بـ {company}", "أكدت {company} المشروع المسند {ref}",
  ],
  de: [
    "Externe Arbeitsbereiche", "Arbeitsbereiche im Überblick", "Kundenbereiche verwalten", "Lieferantenbereiche verwalten", "Prüfen und freigeben",
    "{company} hat die Anfrage {ref} über den Kundenbereich gesendet: {title}", "{name} ({company}) hat eine Nachricht im Arbeitsbereich geschrieben", "{name} bittet Sie, {ref} für {company} freizugeben", "Über {ref} für {company} wurde entschieden", "{company} hat das vergebene Projekt {ref} bestätigt",
  ],
};

export type ExternalMenuKey = Extract<(typeof KEYS)[number], `menu.${string}`>;
export const EXTERNAL_WORDS: Record<string, Record<string, string>> = Object.fromEntries(Object.entries(WORDS).map(([lang, w]) => [lang, Object.fromEntries(KEYS.map((k, i) => [k, w[i]]))]));
