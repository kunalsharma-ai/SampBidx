"use client";
import { useMe } from "./hooks";
import { EXTRA } from "./i18n-extra";
import { MENU_WORDS } from "./i18n-menu";
import { SIDE_WORDS } from "./i18n-side";
import { PRODUCTIVITY_WORDS } from "./i18n-productivity";
import { WORK_WORDS } from "./i18n-work";
import { FEEDBACK_WORDS } from "./i18n-feedback";
import { GUIDE_WORDS } from "./i18n-guide";
import { NOTES_WORDS } from "./i18n-notes";
import { CAPTURE_WORDS } from "./i18n-capture";
import { QUOTES_WORDS } from "./i18n-quotes";
import { EXTERNAL_WORDS } from "./i18n-external";
import { GROUP_WORDS } from "./i18n-groups";

/**
 * Central localisation. Every key has English; other languages fall back to English for keys not yet translated.
 * To add a language: add its code to LANGUAGES in @sampbidx/core and a dictionary here.
 */
type Dict = Record<string, string>;

const en: Dict = {
  // navigation
  "nav.overview": "Overview", "nav.people": "People", "nav.bids": "Bids", "nav.clients": "Clients",
  "nav.branding": "Branding", "nav.activity": "Activity", "nav.projects": "Projects", "nav.onboarding": "Onboarding Hub",
  "nav.support": "Help & Support", "nav.integrations": "Integrations", "nav.email": "Email", "nav.notifications": "Notifications",
  "nav.today": "Today", "nav.myBids": "My bids", "nav.opsBoard": "Operations board", 
  "nav.bidsQuotes": "Bids and quotations", "nav.approvals": "Approvals", "nav.team": "Team", "nav.directory": "Clients and vendors", "nav.activityLog": "Activity log",
  "nav.commandDeck": "Command Deck", "nav.plans": "Plans and Pricing", "nav.catalogue": "Industries and services", "nav.control": "Control Center", "nav.features": "Feature Library", "nav.permissions": "Feature & Integration Permissions",
  "nav.settings": "Global Settings", "nav.audit": "Audit and Logins", "nav.security": "My Security", "nav.supportInbox": "Help & Support",
  "sec.overview": "Overview", "sec.pipeline": "Pipeline", "sec.team": "Team", "sec.directory": "Directory", "sec.communication": "Communication", "sec.integrations": "Integrations", "sec.onboarding": "Onboarding",
  // header
  "hdr.search": "Search or jump to…", "hdr.console": "Console Admin",
  "hdr.newBid": "New bid", "hdr.account": "My account and security", "hdr.signOut": "Sign out",
  // theme menu
  "theme.title": "Appearance", "theme.mode": "Mode", "theme.light": "Light", "theme.dark": "Dark", "theme.system": "System", "theme.palette": "Colour theme",
  "theme.custom": "Custom colours", "theme.preview": "Previewing", "theme.apply": "Apply", "theme.cancel": "Cancel", "theme.reset": "Reset to default",
  "theme.lowContrast": "Low contrast: text may be hard to read", "theme.locked": "Your administrator has fixed the theme",
  "c.primary": "Primary", "c.secondary": "Secondary", "c.accent": "Accent", "c.background": "Background", "c.sidebar": "Sidebar", "c.header": "Header", "c.button": "Buttons", "c.text": "Text", "c.border": "Borders",
  // language
  "lang.title": "Language",
  // notifications
  "ntf.title": "Notifications", "ntf.markAll": "Mark all as read", "ntf.empty": "You're all caught up", "ntf.viewAll": "View all notifications", "ntf.unread": "Unread", "ntf.all": "All",
  "ntf.prefs": "Notification preferences", "ntf.inApp": "In-app notifications", "ntf.email": "Email notifications", "ntf.sound": "Sound", "ntf.frequency": "Email frequency",
  "ntf.instant": "Instantly", "ntf.daily": "Daily digest", "ntf.categories": "Categories", "ntf.save": "Save preferences", "ntf.markRead": "Mark as read", "ntf.open": "Open",
  "cat.performance": "Revenue & performance", "cat.rfq_received": "New request received", "cat.rfq_assigned": "New bid assigned", "cat.deadline": "Deadline approaching", "cat.bid_status": "Bid status changed", "cat.approval": "Approvals",
  "cat.chat_message": "Chat message", "cat.support_message": "Support message", "cat.client_onboarding": "Client onboarding", "cat.vendor_onboarding": "Vendor onboarding",
  "cat.integration_failure": "Integration failure", "cat.smtp_failure": "Email delivery failure", "cat.project_update": "SAMPTREK project update", "cat.payment_update": "Payment status", "cat.announcement": "Announcements",
  "n.rfq.received": "New request {ref}: {title}", "n.rfq.assigned": "Bid {ref} was assigned to you", "n.bid.assigned": "Bid {ref} was assigned to you", "n.deadline.bid": "Bid {ref} is due soon",
  "n.bid.status": "Bid {ref} moved to {status}", "n.terms.approval": "Terms and conditions wait for approval: {name}", "n.terms.rejected": "{name} was sent back: {comment}", "n.terms.exception": "Bid {ref} asks for other terms: {name}", "n.terms.exception_decided": "The other terms for bid {ref} were {decision}", "n.approval.requested": "Bid {ref} is waiting for your approval", "n.approval.decided": "Bid {ref} was {decision}",
  "n.chat.message": "{from} sent you a message", "n.support.message": "New reply on support ticket #{number}", "n.support.ticket": "New support ticket #{number} from {tenant}",
  "n.support.waiting": "{tenant} wrote to you in the support chat", "n.support.added": "{name} added you to the chat with the SampBidx team", "n.support.request": "{tenant}: {subject}", "n.support.status": "Support ticket #{number} is now {status}", "n.onboarding.client": "New client onboarding: {name}", "n.onboarding.vendor": "New vendor onboarding: {name}",
  "n.onboarding.updated": "{name} ({ref}) sent changed onboarding details", "n.onboarding.assigned": "Onboarding {ref} was assigned to you: {name}", "n.onboarding.followup": "Follow-up due for {name} ({ref})", "n.onboarding.delivery_failed": "{name}: a submission could not be stored. {error}", "n.onboarding.decided": "Onboarding {ref} was {decision}", "n.integration.failure": "{provider}: {action} failed", "n.smtp.failure": "Email could not be sent: {error}",
  "n.project.update": "SampTrek update for {name}: {status}", "n.payment.update": "Payment update for {name}: {status}", "n.announcement": "{title}",
  // common
  "btn.save": "Save", "btn.cancel": "Cancel", "btn.send": "Send", "btn.submit": "Submit", "btn.saveDraft": "Save as draft", "btn.edit": "Edit", "btn.approve": "Approve", "btn.reject": "Reject",
  "btn.test": "Test connection", "btn.disconnect": "Disconnect", "btn.configure": "Configure", "btn.retry": "Retry", "btn.sync": "Sync now", "btn.new": "New", "btn.reply": "Reply", "btn.forward": "Forward",
  "btn.attach": "Attach files", "btn.search": "Search", "btn.reopen": "Reopen", "btn.resolve": "Mark resolved", "btn.close": "Close", "btn.copy": "Copy",
  "st.CONNECTED": "Connected", "st.NOT_CONNECTED": "Not connected", "st.CONFIGURATION_REQUIRED": "Configuration required", "st.CONNECTION_ERROR": "Connection error", "st.DISABLED_BY_CONSOLE": "Disabled by Console Admin",
  "val.required": "This field is required", "msg.saved": "Saved", "msg.loading": "Loading…", "msg.typing": "{name} is typing…", "msg.online": "Online", "msg.offline": "Offline",
  // onboarding
  "ob.newClient": "New client", "ob.newVendor": "New vendor", "ob.records": "Onboarding records", "ob.documents": "Documents", "ob.company": "Company information", "ob.contact": "Contact information",
  "ob.commercial": "Commercial information", "ob.business": "Business information", "ob.service": "Service information", "ob.sensitive": "Protected: encrypted and visible only to people with full access",
  // greetings (neutral)
  "greet.morning": "Good morning", "greet.afternoon": "Good afternoon", "greet.evening": "Good evening",
};

const hi: Dict = {
  "nav.overview": "अवलोकन", "nav.people": "लोग", "nav.bids": "बिड", "nav.clients": "क्लाइंट",
  "nav.branding": "ब्रांडिंग", "nav.activity": "गतिविधि", "nav.projects": "प्रोजेक्ट", "nav.onboarding": "ऑनबोर्डिंग हब",
  "nav.support": "सहायता और समर्थन", "nav.integrations": "इंटीग्रेशन", "nav.email": "ईमेल", "nav.notifications": "सूचनाएँ",
  "nav.today": "आज", "nav.myBids": "मेरी बिड", "nav.opsBoard": "संचालन बोर्ड", 
  "nav.bidsQuotes": "बिड और कोटेशन", "nav.approvals": "स्वीकृतियाँ", "nav.team": "टीम", "nav.directory": "क्लाइंट और वेंडर", "nav.activityLog": "गतिविधि लॉग",
  "nav.commandDeck": "कमांड डेक", "nav.plans": "प्लान और मूल्य", "nav.catalogue": "उद्योग और सेवाएँ", "nav.control": "नियंत्रण केंद्र", "nav.features": "फ़ीचर लाइब्रेरी", "nav.permissions": "फ़ीचर और इंटीग्रेशन अनुमतियाँ",
  "nav.settings": "वैश्विक सेटिंग्स", "nav.audit": "ऑडिट और लॉगिन", "nav.security": "मेरी सुरक्षा", "nav.supportInbox": "सहायता और समर्थन",
  "sec.overview": "अवलोकन", "sec.pipeline": "पाइपलाइन", "sec.team": "टीम", "sec.directory": "निर्देशिका", "sec.communication": "संचार", "sec.integrations": "इंटीग्रेशन", "sec.onboarding": "ऑनबोर्डिंग",
  "hdr.search": "खोजें या जाएँ…", "hdr.console": "कंसोल एडमिन",
  "hdr.newBid": "नई बिड", "hdr.account": "मेरा खाता और सुरक्षा", "hdr.signOut": "साइन आउट",
  "theme.title": "रूप-रंग", "theme.mode": "मोड", "theme.light": "लाइट", "theme.dark": "डार्क", "theme.system": "सिस्टम", "theme.palette": "रंग थीम",
  "theme.custom": "कस्टम रंग", "theme.preview": "पूर्वावलोकन", "theme.apply": "लागू करें", "theme.cancel": "रद्द करें", "theme.reset": "डिफ़ॉल्ट पर रीसेट करें",
  "theme.lowContrast": "कम कंट्रास्ट: टेक्स्ट पढ़ना कठिन हो सकता है", "theme.locked": "आपके व्यवस्थापक ने थीम तय कर दी है",
  "c.primary": "प्राथमिक", "c.secondary": "द्वितीयक", "c.accent": "एक्सेंट", "c.background": "पृष्ठभूमि", "c.sidebar": "साइडबार", "c.header": "हेडर", "c.button": "बटन", "c.text": "टेक्स्ट", "c.border": "बॉर्डर",
  "lang.title": "भाषा",
  "ntf.title": "सूचनाएँ", "ntf.markAll": "सभी को पढ़ा हुआ चिह्नित करें", "ntf.empty": "कोई नई सूचना नहीं", "ntf.viewAll": "सभी सूचनाएँ देखें", "ntf.unread": "अपठित", "ntf.all": "सभी",
  "ntf.prefs": "सूचना प्राथमिकताएँ", "ntf.inApp": "ऐप में सूचनाएँ", "ntf.email": "ईमेल सूचनाएँ", "ntf.sound": "ध्वनि", "ntf.frequency": "ईमेल आवृत्ति",
  "ntf.instant": "तुरंत", "ntf.daily": "दैनिक सारांश", "ntf.categories": "श्रेणियाँ", "ntf.save": "प्राथमिकताएँ सहेजें", "ntf.markRead": "पढ़ा हुआ चिह्नित करें", "ntf.open": "खोलें",
  "cat.performance": "राजस्व और प्रदर्शन", "cat.rfq_received": "नया अनुरोध प्राप्त", "cat.rfq_assigned": "नई बिड सौंपी गई", "cat.deadline": "समय सीमा निकट", "cat.bid_status": "बिड की स्थिति बदली", "cat.approval": "स्वीकृतियाँ",
  "cat.chat_message": "चैट संदेश", "cat.support_message": "सहायता संदेश", "cat.client_onboarding": "क्लाइंट ऑनबोर्डिंग", "cat.vendor_onboarding": "वेंडर ऑनबोर्डिंग",
  "cat.integration_failure": "इंटीग्रेशन विफलता", "cat.smtp_failure": "ईमेल वितरण विफल", "cat.project_update": "SAMPTREK प्रोजेक्ट अपडेट", "cat.payment_update": "भुगतान स्थिति", "cat.announcement": "घोषणाएँ",
  "n.rfq.received": "नया अनुरोध {ref}: {title}", "n.rfq.assigned": "बिड {ref} आपको सौंपी गई", "n.bid.assigned": "बिड {ref} आपको सौंपी गई", "n.deadline.bid": "बिड {ref} की समय सीमा निकट है",
  "n.bid.status": "बिड {ref} अब {status} में है", "n.terms.approval": "नियम और शर्तें स्वीकृति की प्रतीक्षा में हैं: {name}", "n.terms.rejected": "{name} वापस भेजा गया: {comment}", "n.terms.exception": "बिड {ref} के लिए अलग शर्तें माँगी गई हैं: {name}", "n.terms.exception_decided": "बिड {ref} की अलग शर्तें: {decision}", "n.approval.requested": "बिड {ref} आपकी स्वीकृति की प्रतीक्षा में है", "n.approval.decided": "बिड {ref}: {decision}",
  "n.chat.message": "{from} ने आपको संदेश भेजा", "n.support.message": "सहायता टिकट #{number} पर नया उत्तर", "n.support.ticket": "{tenant} से नया सहायता टिकट #{number}",
  "n.support.waiting": "{tenant} ने सपोर्ट चैट में आपको लिखा", "n.support.added": "{name} ने आपको SampBidx टीम के साथ चैट में जोड़ा", "n.support.request": "{tenant}: {subject}", "n.support.status": "सहायता टिकट #{number} अब {status} है", "n.onboarding.client": "नया क्लाइंट ऑनबोर्डिंग: {name}", "n.onboarding.vendor": "नया वेंडर ऑनबोर्डिंग: {name}",
  "n.onboarding.updated": "{name} ({ref}) ने बदली हुई ऑनबोर्डिंग जानकारी भेजी", "n.onboarding.assigned": "ऑनबोर्डिंग {ref} आपको सौंपी गई: {name}", "n.onboarding.followup": "{name} ({ref}) के लिए फ़ॉलो-अप का समय हो गया है", "n.onboarding.delivery_failed": "{name}: एक सबमिशन सहेजा नहीं जा सका। {error}", "n.onboarding.decided": "ऑनबोर्डिंग {ref}: {decision}", "n.integration.failure": "{provider}: {action} विफल", "n.smtp.failure": "ईमेल नहीं भेजा जा सका: {error}",
  "n.project.update": "{name} के लिए SampTrek अपडेट: {status}", "n.payment.update": "{name} के लिए भुगतान अपडेट: {status}",
  "btn.save": "सहेजें", "btn.cancel": "रद्द करें", "btn.send": "भेजें", "btn.submit": "जमा करें", "btn.saveDraft": "ड्राफ़्ट सहेजें", "btn.edit": "संपादित करें", "btn.approve": "स्वीकृत करें", "btn.reject": "अस्वीकार करें",
  "btn.test": "कनेक्शन जाँचें", "btn.disconnect": "डिस्कनेक्ट करें", "btn.configure": "कॉन्फ़िगर करें", "btn.retry": "पुनः प्रयास", "btn.sync": "अभी सिंक करें", "btn.new": "नया", "btn.reply": "उत्तर दें", "btn.forward": "आगे भेजें",
  "btn.attach": "फ़ाइलें जोड़ें", "btn.search": "खोजें", "btn.reopen": "फिर से खोलें", "btn.resolve": "हल हुआ चिह्नित करें", "btn.close": "बंद करें", "btn.copy": "कॉपी करें",
  "st.CONNECTED": "कनेक्टेड", "st.NOT_CONNECTED": "कनेक्ट नहीं", "st.CONFIGURATION_REQUIRED": "कॉन्फ़िगरेशन आवश्यक", "st.CONNECTION_ERROR": "कनेक्शन त्रुटि", "st.DISABLED_BY_CONSOLE": "कंसोल एडमिन द्वारा बंद",
  "val.required": "यह फ़ील्ड आवश्यक है", "msg.saved": "सहेजा गया", "msg.loading": "लोड हो रहा है…", "msg.typing": "{name} लिख रहे हैं…", "msg.online": "ऑनलाइन", "msg.offline": "ऑफ़लाइन",
  "ob.newClient": "नया क्लाइंट", "ob.newVendor": "नया वेंडर", "ob.records": "ऑनबोर्डिंग रिकॉर्ड", "ob.documents": "दस्तावेज़", "ob.company": "कंपनी की जानकारी", "ob.contact": "संपर्क जानकारी",
  "ob.commercial": "वाणिज्यिक जानकारी", "ob.business": "व्यावसायिक जानकारी", "ob.service": "सेवा जानकारी", "ob.sensitive": "सुरक्षित: एन्क्रिप्टेड, केवल पूर्ण अनुमति वालों को दिखता है",
  "greet.morning": "सुप्रभात", "greet.afternoon": "नमस्कार", "greet.evening": "शुभ संध्या",
};

const fr: Dict = {
  "nav.overview": "Vue d'ensemble", "nav.people": "Personnes", "nav.bids": "Offres", "nav.clients": "Clients",
  "nav.branding": "Image de marque", "nav.activity": "Activité", "nav.projects": "Projets", "nav.onboarding": "Centre d'intégration",
  "nav.support": "Aide et support", "nav.integrations": "Intégrations", "nav.email": "E-mail", "nav.notifications": "Notifications",
  "nav.today": "Aujourd'hui", "nav.myBids": "Mes offres", "nav.opsBoard": "Tableau des opérations", 
  "nav.bidsQuotes": "Offres et devis", "nav.approvals": "Validations", "nav.team": "Équipe", "nav.directory": "Clients et fournisseurs", "nav.activityLog": "Journal d'activité",
  "nav.commandDeck": "Poste de commande", "nav.plans": "Offres et tarifs", "nav.catalogue": "Secteurs et services", "nav.control": "Centre de contrôle", "nav.features": "Bibliothèque de fonctions", "nav.permissions": "Autorisations des fonctions et intégrations",
  "nav.settings": "Paramètres globaux", "nav.audit": "Audit et connexions", "nav.security": "Ma sécurité", "nav.supportInbox": "Aide et support",
  "sec.overview": "Vue d'ensemble", "sec.pipeline": "Pipeline", "sec.team": "Équipe", "sec.directory": "Annuaire", "sec.communication": "Communication", "sec.integrations": "Intégrations", "sec.onboarding": "Intégration",
  "hdr.search": "Rechercher ou aller à…", "hdr.console": "Console d'administration",
  "hdr.newBid": "Nouvelle offre", "hdr.account": "Mon compte et sécurité", "hdr.signOut": "Se déconnecter",
  "theme.title": "Apparence", "theme.mode": "Mode", "theme.light": "Clair", "theme.dark": "Sombre", "theme.system": "Système", "theme.palette": "Thème de couleurs",
  "theme.custom": "Couleurs personnalisées", "theme.preview": "Aperçu", "theme.apply": "Appliquer", "theme.cancel": "Annuler", "theme.reset": "Rétablir par défaut",
  "theme.lowContrast": "Contraste faible : le texte peut être difficile à lire", "theme.locked": "Votre administrateur a fixé le thème",
  "c.primary": "Principale", "c.secondary": "Secondaire", "c.accent": "Accent", "c.background": "Arrière-plan", "c.sidebar": "Barre latérale", "c.header": "En-tête", "c.button": "Boutons", "c.text": "Texte", "c.border": "Bordures",
  "lang.title": "Langue",
  "ntf.title": "Notifications", "ntf.markAll": "Tout marquer comme lu", "ntf.empty": "Vous êtes à jour", "ntf.viewAll": "Voir toutes les notifications", "ntf.unread": "Non lues", "ntf.all": "Toutes",
  "ntf.prefs": "Préférences de notification", "ntf.inApp": "Notifications dans l'application", "ntf.email": "Notifications par e-mail", "ntf.sound": "Son", "ntf.frequency": "Fréquence des e-mails",
  "ntf.instant": "Immédiatement", "ntf.daily": "Résumé quotidien", "ntf.categories": "Catégories", "ntf.save": "Enregistrer", "ntf.markRead": "Marquer comme lu", "ntf.open": "Ouvrir",
  "cat.performance": "Revenus et performance", "cat.rfq_received": "Nouvel appel d'offres", "cat.rfq_assigned": "Offre ou appel d'offres attribué", "cat.deadline": "Échéance proche", "cat.bid_status": "Statut d'offre modifié", "cat.approval": "Validations",
  "cat.chat_message": "Message de discussion", "cat.support_message": "Message du support", "cat.client_onboarding": "Intégration client", "cat.vendor_onboarding": "Intégration fournisseur",
  "cat.integration_failure": "Échec d'intégration", "cat.smtp_failure": "Échec d'envoi d'e-mail", "cat.project_update": "Mise à jour SAMPTREK", "cat.payment_update": "Statut de paiement", "cat.announcement": "Annonces",
  "n.rfq.received": "Nouvel appel d'offres {ref} : {title}", "n.rfq.assigned": "L'appel d'offres {ref} vous a été attribué", "n.bid.assigned": "L'offre {ref} vous a été attribuée", "n.deadline.bid": "L'offre {ref} arrive à échéance",
  "n.bid.status": "L'offre {ref} est passée à {status}", "n.terms.approval": "Des conditions attendent une validation : {name}", "n.terms.rejected": "{name} a été renvoyé : {comment}", "n.terms.exception": "L'offre {ref} demande d'autres conditions : {name}", "n.terms.exception_decided": "Autres conditions pour l'offre {ref} : {decision}", "n.approval.requested": "L'offre {ref} attend votre validation", "n.approval.decided": "Offre {ref} : {decision}",
  "n.chat.message": "{from} vous a envoyé un message", "n.support.message": "Nouvelle réponse sur le ticket #{number}", "n.support.ticket": "Nouveau ticket #{number} de {tenant}",
  "n.support.waiting": "{tenant} vous a écrit dans le chat du support", "n.support.added": "{name} vous a ajouté au chat avec l'équipe SampBidx", "n.support.request": "{tenant} : {subject}", "n.support.status": "Le ticket #{number} est maintenant {status}", "n.onboarding.client": "Nouvelle intégration client : {name}", "n.onboarding.vendor": "Nouvelle intégration fournisseur : {name}",
  "n.onboarding.updated": "{name} ({ref}) a envoyé des informations d'intégration modifiées", "n.onboarding.assigned": "L'intégration {ref} vous a été attribuée : {name}", "n.onboarding.followup": "Relance à faire pour {name} ({ref})", "n.onboarding.delivery_failed": "{name} : un envoi n'a pas pu être enregistré. {error}", "n.onboarding.decided": "Intégration {ref} : {decision}", "n.integration.failure": "{provider} : échec de {action}", "n.smtp.failure": "L'e-mail n'a pas pu être envoyé : {error}",
  "n.project.update": "Mise à jour SampTrek pour {name} : {status}", "n.payment.update": "Paiement pour {name} : {status}",
  "btn.save": "Enregistrer", "btn.cancel": "Annuler", "btn.send": "Envoyer", "btn.submit": "Soumettre", "btn.saveDraft": "Enregistrer le brouillon", "btn.edit": "Modifier", "btn.approve": "Valider", "btn.reject": "Refuser",
  "btn.test": "Tester la connexion", "btn.disconnect": "Déconnecter", "btn.configure": "Configurer", "btn.retry": "Réessayer", "btn.sync": "Synchroniser", "btn.new": "Nouveau", "btn.reply": "Répondre", "btn.forward": "Transférer",
  "btn.attach": "Joindre des fichiers", "btn.search": "Rechercher", "btn.reopen": "Rouvrir", "btn.resolve": "Marquer comme résolu", "btn.close": "Fermer", "btn.copy": "Copier",
  "st.CONNECTED": "Connecté", "st.NOT_CONNECTED": "Non connecté", "st.CONFIGURATION_REQUIRED": "Configuration requise", "st.CONNECTION_ERROR": "Erreur de connexion", "st.DISABLED_BY_CONSOLE": "Désactivé par la console",
  "val.required": "Ce champ est obligatoire", "msg.saved": "Enregistré", "msg.loading": "Chargement…", "msg.typing": "{name} écrit…", "msg.online": "En ligne", "msg.offline": "Hors ligne",
  "ob.newClient": "Nouveau client", "ob.newVendor": "Nouveau fournisseur", "ob.records": "Dossiers d'intégration", "ob.documents": "Documents", "ob.company": "Informations sur l'entreprise", "ob.contact": "Coordonnées",
  "ob.commercial": "Informations commerciales", "ob.business": "Informations métier", "ob.service": "Informations sur les services", "ob.sensitive": "Protégé : chiffré et visible uniquement avec un accès complet",
  "greet.morning": "Bonjour", "greet.afternoon": "Bon après-midi", "greet.evening": "Bonsoir",
};

const es: Dict = {
  "nav.overview": "Resumen", "nav.people": "Personas", "nav.bids": "Ofertas", "nav.clients": "Clientes",
  "nav.branding": "Marca", "nav.activity": "Actividad", "nav.projects": "Proyectos", "nav.onboarding": "Centro de altas",
  "nav.support": "Ayuda y soporte", "nav.integrations": "Integraciones", "nav.email": "Correo", "nav.notifications": "Notificaciones",
  "nav.today": "Hoy", "nav.myBids": "Mis ofertas", "nav.opsBoard": "Tablero de operaciones", 
  "nav.bidsQuotes": "Ofertas y cotizaciones", "nav.approvals": "Aprobaciones", "nav.team": "Equipo", "nav.directory": "Clientes y proveedores", "nav.activityLog": "Registro de actividad",
  "nav.commandDeck": "Centro de mando", "nav.plans": "Planes y precios", "nav.catalogue": "Sectores y servicios", "nav.control": "Centro de control", "nav.features": "Biblioteca de funciones", "nav.permissions": "Permisos de funciones e integraciones",
  "nav.settings": "Configuración global", "nav.audit": "Auditoría y accesos", "nav.security": "Mi seguridad", "nav.supportInbox": "Ayuda y soporte",
  "sec.overview": "Resumen", "sec.pipeline": "Embudo", "sec.team": "Equipo", "sec.directory": "Directorio", "sec.communication": "Comunicación", "sec.integrations": "Integraciones", "sec.onboarding": "Alta",
  "hdr.search": "Buscar o ir a…", "hdr.console": "Consola de administración",
  "hdr.newBid": "Nueva oferta", "hdr.account": "Mi cuenta y seguridad", "hdr.signOut": "Cerrar sesión",
  "theme.title": "Apariencia", "theme.mode": "Modo", "theme.light": "Claro", "theme.dark": "Oscuro", "theme.system": "Sistema", "theme.palette": "Tema de color",
  "theme.custom": "Colores personalizados", "theme.preview": "Vista previa", "theme.apply": "Aplicar", "theme.cancel": "Cancelar", "theme.reset": "Restablecer",
  "theme.lowContrast": "Contraste bajo: el texto puede ser difícil de leer", "theme.locked": "Su administrador ha fijado el tema",
  "c.primary": "Principal", "c.secondary": "Secundario", "c.accent": "Acento", "c.background": "Fondo", "c.sidebar": "Barra lateral", "c.header": "Encabezado", "c.button": "Botones", "c.text": "Texto", "c.border": "Bordes",
  "lang.title": "Idioma",
  "ntf.title": "Notificaciones", "ntf.markAll": "Marcar todo como leído", "ntf.empty": "Está al día", "ntf.viewAll": "Ver todas las notificaciones", "ntf.unread": "No leídas", "ntf.all": "Todas",
  "ntf.prefs": "Preferencias de notificación", "ntf.inApp": "Notificaciones en la aplicación", "ntf.email": "Notificaciones por correo", "ntf.sound": "Sonido", "ntf.frequency": "Frecuencia de correo",
  "ntf.instant": "Al instante", "ntf.daily": "Resumen diario", "ntf.categories": "Categorías", "ntf.save": "Guardar preferencias", "ntf.markRead": "Marcar como leída", "ntf.open": "Abrir",
  "cat.performance": "Ingresos y rendimiento", "cat.rfq_received": "Nueva solicitud recibida", "cat.rfq_assigned": "Oferta o solicitud asignada", "cat.deadline": "Plazo próximo", "cat.bid_status": "Cambio de estado de oferta", "cat.approval": "Aprobaciones",
  "cat.chat_message": "Mensaje de chat", "cat.support_message": "Mensaje de soporte", "cat.client_onboarding": "Alta de cliente", "cat.vendor_onboarding": "Alta de proveedor",
  "cat.integration_failure": "Fallo de integración", "cat.smtp_failure": "Fallo de envío de correo", "cat.project_update": "Actualización de SAMPTREK", "cat.payment_update": "Estado de pago", "cat.announcement": "Anuncios",
  "n.rfq.received": "Nueva solicitud {ref}: {title}", "n.rfq.assigned": "Se le asignó la solicitud {ref}", "n.bid.assigned": "Se le asignó la oferta {ref}", "n.deadline.bid": "La oferta {ref} vence pronto",
  "n.bid.status": "La oferta {ref} pasó a {status}", "n.terms.approval": "Hay condiciones pendientes de aprobación: {name}", "n.terms.rejected": "{name} fue devuelto: {comment}", "n.terms.exception": "La oferta {ref} pide otras condiciones: {name}", "n.terms.exception_decided": "Otras condiciones de la oferta {ref}: {decision}", "n.approval.requested": "La oferta {ref} espera su aprobación", "n.approval.decided": "Oferta {ref}: {decision}",
  "n.chat.message": "{from} le envió un mensaje", "n.support.message": "Nueva respuesta en el ticket #{number}", "n.support.ticket": "Nuevo ticket #{number} de {tenant}",
  "n.support.waiting": "{tenant} le escribió en el chat de soporte", "n.support.added": "{name} le añadió al chat con el equipo de SampBidx", "n.support.request": "{tenant}: {subject}", "n.support.status": "El ticket #{number} ahora está {status}", "n.onboarding.client": "Nueva alta de cliente: {name}", "n.onboarding.vendor": "Nueva alta de proveedor: {name}",
  "n.onboarding.updated": "{name} ({ref}) envió datos de alta modificados", "n.onboarding.assigned": "Se te asignó el alta {ref}: {name}", "n.onboarding.followup": "Seguimiento pendiente para {name} ({ref})", "n.onboarding.delivery_failed": "{name}: no se pudo guardar un envío. {error}", "n.onboarding.decided": "Alta {ref}: {decision}", "n.integration.failure": "{provider}: falló {action}", "n.smtp.failure": "No se pudo enviar el correo: {error}",
  "n.project.update": "Actualización de SampTrek para {name}: {status}", "n.payment.update": "Pago de {name}: {status}",
  "btn.save": "Guardar", "btn.cancel": "Cancelar", "btn.send": "Enviar", "btn.submit": "Enviar solicitud", "btn.saveDraft": "Guardar borrador", "btn.edit": "Editar", "btn.approve": "Aprobar", "btn.reject": "Rechazar",
  "btn.test": "Probar conexión", "btn.disconnect": "Desconectar", "btn.configure": "Configurar", "btn.retry": "Reintentar", "btn.sync": "Sincronizar", "btn.new": "Nuevo", "btn.reply": "Responder", "btn.forward": "Reenviar",
  "btn.attach": "Adjuntar archivos", "btn.search": "Buscar", "btn.reopen": "Reabrir", "btn.resolve": "Marcar resuelto", "btn.close": "Cerrar", "btn.copy": "Copiar",
  "st.CONNECTED": "Conectado", "st.NOT_CONNECTED": "No conectado", "st.CONFIGURATION_REQUIRED": "Requiere configuración", "st.CONNECTION_ERROR": "Error de conexión", "st.DISABLED_BY_CONSOLE": "Desactivado por la consola",
  "val.required": "Este campo es obligatorio", "msg.saved": "Guardado", "msg.loading": "Cargando…", "msg.typing": "{name} está escribiendo…", "msg.online": "En línea", "msg.offline": "Desconectado",
  "ob.newClient": "Nuevo cliente", "ob.newVendor": "Nuevo proveedor", "ob.records": "Registros de alta", "ob.documents": "Documentos", "ob.company": "Datos de la empresa", "ob.contact": "Datos de contacto",
  "ob.commercial": "Datos comerciales", "ob.business": "Datos del negocio", "ob.service": "Datos del servicio", "ob.sensitive": "Protegido: cifrado y visible solo con acceso completo",
  "greet.morning": "Buenos días", "greet.afternoon": "Buenas tardes", "greet.evening": "Buenas noches",
};

const ar: Dict = {
  "nav.overview": "نظرة عامة", "nav.people": "الأشخاص", "nav.bids": "العروض", "nav.clients": "العملاء",
  "nav.branding": "الهوية", "nav.activity": "النشاط", "nav.projects": "المشاريع", "nav.onboarding": "مركز التسجيل",
  "nav.support": "المساعدة والدعم", "nav.integrations": "التكاملات", "nav.email": "البريد", "nav.notifications": "الإشعارات",
  "nav.today": "اليوم", "nav.myBids": "عروضي", "nav.opsBoard": "لوحة العمليات", 
  "nav.bidsQuotes": "العروض والتسعيرات", "nav.approvals": "الموافقات", "nav.team": "الفريق", "nav.directory": "العملاء والموردون", "nav.activityLog": "سجل النشاط",
  "nav.commandDeck": "مركز القيادة", "nav.plans": "الخطط والأسعار", "nav.catalogue": "القطاعات والخدمات", "nav.control": "مركز التحكم", "nav.features": "مكتبة الميزات", "nav.permissions": "أذونات الميزات والتكاملات",
  "nav.settings": "الإعدادات العامة", "nav.audit": "التدقيق وتسجيلات الدخول", "nav.security": "أماني", "nav.supportInbox": "المساعدة والدعم",
  "sec.overview": "نظرة عامة", "sec.pipeline": "خط العمل", "sec.team": "الفريق", "sec.directory": "الدليل", "sec.communication": "التواصل", "sec.integrations": "التكاملات", "sec.onboarding": "التسجيل",
  "hdr.search": "ابحث أو انتقل إلى…", "hdr.console": "وحدة الإدارة",
  "hdr.newBid": "عرض جديد", "hdr.account": "حسابي والأمان", "hdr.signOut": "تسجيل الخروج",
  "theme.title": "المظهر", "theme.mode": "الوضع", "theme.light": "فاتح", "theme.dark": "داكن", "theme.system": "النظام", "theme.palette": "سمة الألوان",
  "theme.custom": "ألوان مخصصة", "theme.preview": "معاينة", "theme.apply": "تطبيق", "theme.cancel": "إلغاء", "theme.reset": "إعادة الافتراضي",
  "theme.lowContrast": "تباين منخفض: قد يصعب قراءة النص", "theme.locked": "قام المسؤول بتثبيت السمة",
  "c.primary": "أساسي", "c.secondary": "ثانوي", "c.accent": "مميز", "c.background": "الخلفية", "c.sidebar": "الشريط الجانبي", "c.header": "الترويسة", "c.button": "الأزرار", "c.text": "النص", "c.border": "الحدود",
  "lang.title": "اللغة",
  "ntf.title": "الإشعارات", "ntf.markAll": "تعليم الكل كمقروء", "ntf.empty": "لا توجد إشعارات جديدة", "ntf.viewAll": "عرض كل الإشعارات", "ntf.unread": "غير مقروءة", "ntf.all": "الكل",
  "ntf.prefs": "تفضيلات الإشعارات", "ntf.inApp": "إشعارات داخل التطبيق", "ntf.email": "إشعارات البريد", "ntf.sound": "الصوت", "ntf.frequency": "تكرار البريد",
  "ntf.instant": "فورًا", "ntf.daily": "ملخص يومي", "ntf.categories": "الفئات", "ntf.save": "حفظ التفضيلات", "ntf.markRead": "تعليم كمقروء", "ntf.open": "فتح",
  "cat.performance": "الإيرادات والأداء", "cat.rfq_received": "طلب عرض جديد", "cat.rfq_assigned": "إسناد عرض أو طلب", "cat.deadline": "اقتراب الموعد النهائي", "cat.bid_status": "تغيّر حالة العرض", "cat.approval": "الموافقات",
  "cat.chat_message": "رسالة دردشة", "cat.support_message": "رسالة دعم", "cat.client_onboarding": "تسجيل عميل", "cat.vendor_onboarding": "تسجيل مورد",
  "cat.integration_failure": "فشل التكامل", "cat.smtp_failure": "فشل إرسال البريد", "cat.project_update": "تحديث مشروع SAMPTREK", "cat.payment_update": "حالة الدفع", "cat.announcement": "الإعلانات",
  "n.rfq.received": "طلب جديد {ref}: {title}", "n.rfq.assigned": "تم إسناد الطلب {ref} إليك", "n.bid.assigned": "تم إسناد العرض {ref} إليك", "n.deadline.bid": "يقترب موعد العرض {ref}",
  "n.bid.status": "انتقل العرض {ref} إلى {status}", "n.terms.approval": "شروط وأحكام بانتظار الموافقة: {name}", "n.terms.rejected": "أُعيد {name}: {comment}", "n.terms.exception": "العرض {ref} يطلب شروطًا أخرى: {name}", "n.terms.exception_decided": "الشروط الأخرى للعرض {ref}: {decision}", "n.approval.requested": "العرض {ref} بانتظار موافقتك", "n.approval.decided": "العرض {ref}: {decision}",
  "n.chat.message": "أرسل لك {from} رسالة", "n.support.message": "رد جديد على تذكرة الدعم #{number}", "n.support.ticket": "تذكرة دعم جديدة #{number} من {tenant}",
  "n.support.waiting": "كتب لك {tenant} في محادثة الدعم", "n.support.added": "أضافك {name} إلى المحادثة مع فريق SampBidx", "n.support.request": "{tenant}: {subject}", "n.support.status": "تذكرة الدعم #{number} الآن {status}", "n.onboarding.client": "تسجيل عميل جديد: {name}", "n.onboarding.vendor": "تسجيل مورد جديد: {name}",
  "n.onboarding.updated": "أرسل {name} ({ref}) بيانات تسجيل معدّلة", "n.onboarding.assigned": "تم إسناد التسجيل {ref} إليك: {name}", "n.onboarding.followup": "حان موعد المتابعة مع {name} ({ref})", "n.onboarding.delivery_failed": "{name}: تعذّر حفظ أحد الطلبات. {error}", "n.onboarding.decided": "التسجيل {ref}: {decision}", "n.integration.failure": "{provider}: فشل {action}", "n.smtp.failure": "تعذّر إرسال البريد: {error}",
  "n.project.update": "تحديث SampTrek لـ {name}: {status}", "n.payment.update": "تحديث الدفع لـ {name}: {status}",
  "btn.save": "حفظ", "btn.cancel": "إلغاء", "btn.send": "إرسال", "btn.submit": "تقديم", "btn.saveDraft": "حفظ كمسودة", "btn.edit": "تعديل", "btn.approve": "موافقة", "btn.reject": "رفض",
  "btn.test": "اختبار الاتصال", "btn.disconnect": "قطع الاتصال", "btn.configure": "إعداد", "btn.retry": "إعادة المحاولة", "btn.sync": "مزامنة الآن", "btn.new": "جديد", "btn.reply": "رد", "btn.forward": "إعادة توجيه",
  "btn.attach": "إرفاق ملفات", "btn.search": "بحث", "btn.reopen": "إعادة فتح", "btn.resolve": "تعليم كمحلول", "btn.close": "إغلاق", "btn.copy": "نسخ",
  "st.CONNECTED": "متصل", "st.NOT_CONNECTED": "غير متصل", "st.CONFIGURATION_REQUIRED": "يتطلب الإعداد", "st.CONNECTION_ERROR": "خطأ في الاتصال", "st.DISABLED_BY_CONSOLE": "معطّل من وحدة الإدارة",
  "val.required": "هذا الحقل مطلوب", "msg.saved": "تم الحفظ", "msg.loading": "جارٍ التحميل…", "msg.typing": "{name} يكتب…", "msg.online": "متصل", "msg.offline": "غير متصل",
  "ob.newClient": "عميل جديد", "ob.newVendor": "مورد جديد", "ob.records": "سجلات التسجيل", "ob.documents": "المستندات", "ob.company": "معلومات الشركة", "ob.contact": "معلومات الاتصال",
  "ob.commercial": "المعلومات التجارية", "ob.business": "معلومات النشاط", "ob.service": "معلومات الخدمة", "ob.sensitive": "محمي: مشفّر ولا يظهر إلا لمن لديه صلاحية كاملة",
  "greet.morning": "صباح الخير", "greet.afternoon": "مساء الخير", "greet.evening": "مساء الخير",
};

const de: Dict = {
  "nav.overview": "Übersicht", "nav.people": "Personen", "nav.bids": "Angebote", "nav.clients": "Kunden",
  "nav.branding": "Branding", "nav.activity": "Aktivität", "nav.projects": "Projekte", "nav.onboarding": "Onboarding Hub",
  "nav.support": "Hilfe und Support", "nav.integrations": "Integrationen", "nav.email": "E-Mail", "nav.notifications": "Benachrichtigungen",
  "nav.today": "Heute", "nav.myBids": "Meine Angebote", "nav.opsBoard": "Betriebsübersicht", 
  "nav.bidsQuotes": "Angebote und Kalkulationen", "nav.approvals": "Freigaben", "nav.team": "Team", "nav.directory": "Kunden und Lieferanten", "nav.activityLog": "Aktivitätsprotokoll",
  "nav.commandDeck": "Kommandozentrale", "nav.plans": "Pläne und Preise", "nav.catalogue": "Branchen und Leistungen", "nav.control": "Kontrollzentrum", "nav.features": "Funktionsbibliothek", "nav.permissions": "Funktions- und Integrationsrechte",
  "nav.settings": "Globale Einstellungen", "nav.audit": "Audit und Anmeldungen", "nav.security": "Meine Sicherheit", "nav.supportInbox": "Hilfe und Support",
  "sec.overview": "Übersicht", "sec.pipeline": "Pipeline", "sec.team": "Team", "sec.directory": "Verzeichnis", "sec.communication": "Kommunikation", "sec.integrations": "Integrationen", "sec.onboarding": "Onboarding",
  "hdr.search": "Suchen oder springen…", "hdr.console": "Admin-Konsole",
  "hdr.newBid": "Neues Angebot", "hdr.account": "Mein Konto und Sicherheit", "hdr.signOut": "Abmelden",
  "theme.title": "Darstellung", "theme.mode": "Modus", "theme.light": "Hell", "theme.dark": "Dunkel", "theme.system": "System", "theme.palette": "Farbschema",
  "theme.custom": "Eigene Farben", "theme.preview": "Vorschau", "theme.apply": "Übernehmen", "theme.cancel": "Abbrechen", "theme.reset": "Auf Standard zurücksetzen",
  "theme.lowContrast": "Geringer Kontrast: Text ist evtl. schwer lesbar", "theme.locked": "Ihr Administrator hat das Design festgelegt",
  "c.primary": "Primär", "c.secondary": "Sekundär", "c.accent": "Akzent", "c.background": "Hintergrund", "c.sidebar": "Seitenleiste", "c.header": "Kopfzeile", "c.button": "Schaltflächen", "c.text": "Text", "c.border": "Rahmen",
  "lang.title": "Sprache",
  "ntf.title": "Benachrichtigungen", "ntf.markAll": "Alle als gelesen markieren", "ntf.empty": "Alles erledigt", "ntf.viewAll": "Alle Benachrichtigungen", "ntf.unread": "Ungelesen", "ntf.all": "Alle",
  "ntf.prefs": "Benachrichtigungseinstellungen", "ntf.inApp": "In-App-Benachrichtigungen", "ntf.email": "E-Mail-Benachrichtigungen", "ntf.sound": "Ton", "ntf.frequency": "E-Mail-Häufigkeit",
  "ntf.instant": "Sofort", "ntf.daily": "Tägliche Zusammenfassung", "ntf.categories": "Kategorien", "ntf.save": "Einstellungen speichern", "ntf.markRead": "Als gelesen markieren", "ntf.open": "Öffnen",
  "cat.performance": "Umsatz und Leistung", "cat.rfq_received": "Neue Anfrage", "cat.rfq_assigned": "Angebot oder Anfrage zugewiesen", "cat.deadline": "Frist läuft ab", "cat.bid_status": "Angebotsstatus geändert", "cat.approval": "Freigaben",
  "cat.chat_message": "Chat-Nachricht", "cat.support_message": "Support-Nachricht", "cat.client_onboarding": "Kunden-Onboarding", "cat.vendor_onboarding": "Lieferanten-Onboarding",
  "cat.integration_failure": "Integrationsfehler", "cat.smtp_failure": "E-Mail-Zustellfehler", "cat.project_update": "SAMPTREK-Projektupdate", "cat.payment_update": "Zahlungsstatus", "cat.announcement": "Ankündigungen",
  "n.rfq.received": "Neue Anfrage {ref}: {title}", "n.rfq.assigned": "Anfrage {ref} wurde Ihnen zugewiesen", "n.bid.assigned": "Angebot {ref} wurde Ihnen zugewiesen", "n.deadline.bid": "Angebot {ref} ist bald fällig",
  "n.bid.status": "Angebot {ref} ist jetzt {status}", "n.terms.approval": "Geschäftsbedingungen warten auf Freigabe: {name}", "n.terms.rejected": "{name} wurde zurückgegeben: {comment}", "n.terms.exception": "Angebot {ref} bittet um andere Bedingungen: {name}", "n.terms.exception_decided": "Andere Bedingungen für Angebot {ref}: {decision}", "n.approval.requested": "Angebot {ref} wartet auf Ihre Freigabe", "n.approval.decided": "Angebot {ref}: {decision}",
  "n.chat.message": "{from} hat Ihnen geschrieben", "n.support.message": "Neue Antwort zu Ticket #{number}", "n.support.ticket": "Neues Ticket #{number} von {tenant}",
  "n.support.waiting": "{tenant} hat Ihnen im Support-Chat geschrieben", "n.support.added": "{name} hat Sie zum Chat mit dem SampBidx-Team hinzugefügt", "n.support.request": "{tenant}: {subject}", "n.support.status": "Ticket #{number} ist jetzt {status}", "n.onboarding.client": "Neues Kunden-Onboarding: {name}", "n.onboarding.vendor": "Neues Lieferanten-Onboarding: {name}",
  "n.onboarding.updated": "{name} ({ref}) hat geänderte Onboarding-Angaben gesendet", "n.onboarding.assigned": "Onboarding {ref} wurde Ihnen zugewiesen: {name}", "n.onboarding.followup": "Wiedervorlage fällig für {name} ({ref})", "n.onboarding.delivery_failed": "{name}: Eine Einsendung konnte nicht gespeichert werden. {error}", "n.onboarding.decided": "Onboarding {ref}: {decision}", "n.integration.failure": "{provider}: {action} fehlgeschlagen", "n.smtp.failure": "E-Mail konnte nicht gesendet werden: {error}",
  "n.project.update": "SampTrek-Update für {name}: {status}", "n.payment.update": "Zahlung für {name}: {status}",
  "btn.save": "Speichern", "btn.cancel": "Abbrechen", "btn.send": "Senden", "btn.submit": "Einreichen", "btn.saveDraft": "Als Entwurf speichern", "btn.edit": "Bearbeiten", "btn.approve": "Freigeben", "btn.reject": "Ablehnen",
  "btn.test": "Verbindung testen", "btn.disconnect": "Trennen", "btn.configure": "Konfigurieren", "btn.retry": "Erneut versuchen", "btn.sync": "Jetzt synchronisieren", "btn.new": "Neu", "btn.reply": "Antworten", "btn.forward": "Weiterleiten",
  "btn.attach": "Dateien anhängen", "btn.search": "Suchen", "btn.reopen": "Wieder öffnen", "btn.resolve": "Als gelöst markieren", "btn.close": "Schließen", "btn.copy": "Kopieren",
  "st.CONNECTED": "Verbunden", "st.NOT_CONNECTED": "Nicht verbunden", "st.CONFIGURATION_REQUIRED": "Konfiguration erforderlich", "st.CONNECTION_ERROR": "Verbindungsfehler", "st.DISABLED_BY_CONSOLE": "Von der Konsole deaktiviert",
  "val.required": "Pflichtfeld", "msg.saved": "Gespeichert", "msg.loading": "Wird geladen…", "msg.typing": "{name} schreibt…", "msg.online": "Online", "msg.offline": "Offline",
  "ob.newClient": "Neuer Kunde", "ob.newVendor": "Neuer Lieferant", "ob.records": "Onboarding-Datensätze", "ob.documents": "Dokumente", "ob.company": "Unternehmensdaten", "ob.contact": "Kontaktdaten",
  "ob.commercial": "Kaufmännische Angaben", "ob.business": "Geschäftsangaben", "ob.service": "Leistungsangaben", "ob.sensitive": "Geschützt: verschlüsselt, nur mit Vollzugriff sichtbar",
  "greet.morning": "Guten Morgen", "greet.afternoon": "Guten Tag", "greet.evening": "Guten Abend",
};

export const DICTS: Record<string, Dict> = { en, hi, fr, es, ar, de };
for (const more of [EXTRA, MENU_WORDS, SIDE_WORDS, WORK_WORDS, PRODUCTIVITY_WORDS, FEEDBACK_WORDS, GUIDE_WORDS, NOTES_WORDS, QUOTES_WORDS, EXTERNAL_WORDS, GROUP_WORDS, CAPTURE_WORDS]) for (const [lang, d] of Object.entries(more)) DICTS[lang] = { ...DICTS[lang], ...d };
Object.assign(en, EXTRA.en, MENU_WORDS.en, SIDE_WORDS.en, WORK_WORDS.en, PRODUCTIVITY_WORDS.en, FEEDBACK_WORDS.en, GUIDE_WORDS.en, NOTES_WORDS.en, QUOTES_WORDS.en, EXTERNAL_WORDS.en, GROUP_WORDS.en, CAPTURE_WORDS.en);

export function translate(lang: string, key: string, params?: Record<string, unknown>) {
  const s = DICTS[lang]?.[key] ?? en[key] ?? key;
  return params ? s.replace(/\{(\w+)\}/g, (_, k) => String(params[k] ?? "")) : s;
}

/** t("nav.bids") in the signed-in person's language. */
export function useT() {
  const { data: me } = useMe();
  const lang = me?.preferences?.language ?? "en";
  const t = (key: string, params?: Record<string, unknown>) => translate(lang, key, params);
  return Object.assign(t, { lang, dir: lang === "ar" ? "rtl" : "ltr" });
}
