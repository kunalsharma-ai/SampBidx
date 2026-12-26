/** Words of Employee Work Status: its menu entry and pages, the Console entry and the notifications. Every language has every key. */
const KEYS = [
  "menu.workStatus", "menu.myWork", "menu.wkLive", "menu.wkPeople", "menu.wkDetails", "menu.wkTimeline", "menu.wkCompare", "menu.wkReports", "menu.wkTargets", "menu.wkLeave", "menu.wkAlerts", "nav.workStatus",
  "n.work.team_alert", "n.work.team_good", "n.work.own_pending_high", "n.work.own_overdue_bids", "n.work.own_costing_pending", "n.work.own_followups_missed", "n.work.own_late_submission", "n.work.own_inactive", "n.work.own_target_behind", "n.work.own_target_close", "n.work.own_target_reached",
] as const;

const WORDS: Record<string, string[]> = {
  en: [
    "Employee Work Status", "My work", "Live overview", "Employees", "Work details", "Timeline", "Comparison", "Reports", "Targets", "Leave", "Alerts & rules", "Work Status",
    "{name}: {what} ({value})", "{name}: {what}, {value} of {at}", "You have {value} pending bids. Ask for help if this is too much", "{value} of your bids are past the deadline", "{value} of your bids wait for a costing", "{value} of your follow-ups are overdue", "{value} of your bids were submitted after the deadline today", "No work was recorded for {value} working hours. Enter leave or offline work if you are away", "{what}: {value} of {at} so far today", "Almost there. {what}: {value} of {at}", "Target reached. {what}: {value} of {at}",
  ],
  hi: [
    "कर्मचारी कार्य स्थिति", "मेरा काम", "लाइव अवलोकन", "कर्मचारी", "कार्य विवरण", "टाइमलाइन", "तुलना", "रिपोर्ट", "लक्ष्य", "छुट्टी", "अलर्ट और नियम", "कार्य स्थिति",
    "{name}: {what} ({value})", "{name}: {what}, {at} में से {value}", "आपके पास {value} लंबित बिड हैं। ज़्यादा हों तो मदद माँगें", "आपकी {value} बिड की समय सीमा निकल चुकी है", "आपकी {value} बिड लागत की प्रतीक्षा में हैं", "आपके {value} फ़ॉलो-अप समय से पीछे हैं", "आज आपकी {value} बिड समय सीमा के बाद जमा हुईं", "{value} कार्य घंटों से कोई काम दर्ज नहीं हुआ। बाहर हों तो छुट्टी या ऑफ़लाइन काम दर्ज करें", "{what}: आज अब तक {at} में से {value}", "बस थोड़ा और। {what}: {at} में से {value}", "लक्ष्य पूरा हुआ। {what}: {at} में से {value}",
  ],
  fr: [
    "Suivi du travail des employés", "Mon travail", "Vue en direct", "Employés", "Détail du travail", "Chronologie", "Comparaison", "Rapports", "Objectifs", "Congés", "Alertes et règles", "Suivi du travail",
    "{name} : {what} ({value})", "{name} : {what}, {value} sur {at}", "Vous avez {value} offres en attente. Demandez de l’aide si c’est trop", "{value} de vos offres ont dépassé l’échéance", "{value} de vos offres attendent un chiffrage", "{value} de vos relances sont en retard", "{value} de vos offres ont été soumises après l’échéance aujourd’hui", "Aucun travail enregistré depuis {value} heures ouvrées. Indiquez un congé ou un travail hors ligne si vous êtes absent", "{what} : {value} sur {at} aujourd’hui", "Presque atteint. {what} : {value} sur {at}", "Objectif atteint. {what} : {value} sur {at}",
  ],
  es: [
    "Estado de trabajo de empleados", "Mi trabajo", "Vista en vivo", "Empleados", "Detalle del trabajo", "Cronología", "Comparación", "Informes", "Objetivos", "Ausencias", "Alertas y reglas", "Estado de trabajo",
    "{name}: {what} ({value})", "{name}: {what}, {value} de {at}", "Tiene {value} ofertas pendientes. Pida ayuda si es demasiado", "{value} de sus ofertas han superado el plazo", "{value} de sus ofertas esperan un cálculo de costes", "{value} de sus seguimientos están atrasados", "{value} de sus ofertas se enviaron hoy fuera de plazo", "No se registró trabajo durante {value} horas laborables. Indique una ausencia o trabajo fuera de línea si no está", "{what}: {value} de {at} hoy hasta ahora", "Casi conseguido. {what}: {value} de {at}", "Objetivo alcanzado. {what}: {value} de {at}",
  ],
  ar: [
    "حالة عمل الموظفين", "عملي", "نظرة مباشرة", "الموظفون", "تفاصيل العمل", "الجدول الزمني", "المقارنة", "التقارير", "الأهداف", "الإجازات", "التنبيهات والقواعد", "حالة العمل",
    "{name}: {what} ({value})", "{name}: {what}، {value} من {at}", "لديك {value} عروض معلقة. اطلب المساعدة إذا كان ذلك كثيرًا", "تجاوز {value} من عروضك الموعد النهائي", "ينتظر {value} من عروضك حساب التكلفة", "تأخر {value} من متابعاتك", "قُدّم {value} من عروضك اليوم بعد الموعد النهائي", "لم يُسجل أي عمل منذ {value} ساعات عمل. أدخل إجازة أو عملًا خارج التطبيق إذا كنت غائبًا", "{what}: {value} من {at} حتى الآن اليوم", "اقتربت. {what}: {value} من {at}", "تم بلوغ الهدف. {what}: {value} من {at}",
  ],
  de: [
    "Arbeitsstatus der Mitarbeiter", "Meine Arbeit", "Live-Übersicht", "Mitarbeiter", "Arbeit im Detail", "Verlauf", "Vergleich", "Berichte", "Ziele", "Urlaub", "Hinweise & Regeln", "Arbeitsstatus",
    "{name}: {what} ({value})", "{name}: {what}, {value} von {at}", "Sie haben {value} offene Angebote. Bitten Sie um Hilfe, wenn das zu viel ist", "{value} Ihrer Angebote haben die Frist überschritten", "{value} Ihrer Angebote warten auf eine Kalkulation", "{value} Ihrer Nachfass-Termine sind überfällig", "{value} Ihrer Angebote wurden heute nach der Frist eingereicht", "Seit {value} Arbeitsstunden wurde keine Arbeit erfasst. Tragen Sie Urlaub oder Offline-Arbeit ein, wenn Sie weg sind", "{what}: heute bisher {value} von {at}", "Fast geschafft. {what}: {value} von {at}", "Ziel erreicht. {what}: {value} von {at}",
  ],
};

export type WorkMenuKey = Extract<(typeof KEYS)[number], `menu.${string}`>;
export const WORK_WORDS: Record<string, Record<string, string>> = Object.fromEntries(Object.entries(WORDS).map(([lang, w]) => [lang, Object.fromEntries(KEYS.map((k, i) => [k, w[i]]))]));
