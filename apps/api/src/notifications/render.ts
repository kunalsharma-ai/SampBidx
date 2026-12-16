/** English text for notification emails. The web app renders in-app notifications in each user's language. */
const T: Record<string, string> = {
  "rfq.received": "New RFQ {ref}: {title}",
  "rfq.assigned": "RFQ {ref} was assigned to you",
  "bid.assigned": "Bid {ref} was assigned to you",
  "deadline.bid": "Bid {ref} is due soon",
  "bid.status": "Bid {ref} moved to {status}",
  "approval.requested": "Bid {ref} is waiting for your approval",
  "approval.decided": "Bid {ref} was {decision}",
  "chat.message": "{from} sent you a message",
  "support.message": "New reply on support ticket #{number}",
  "support.ticket": "New support ticket #{number} from {tenant}",
  "support.status": "Support ticket #{number} is now {status}",
  "onboarding.client": "New client onboarding: {name}",
  "onboarding.vendor": "New vendor onboarding: {name}",
  "onboarding.decided": "Onboarding {ref} was {decision}",
  "integration.failure": "{provider}: {action} failed",
  "smtp.failure": "Email could not be sent: {error}",
  "project.update": "SAMPTREK update for {name}: {status}",
  "payment.update": "Payment update for {name}: {status}",
  "announcement": "{title}",
  "procurement.vendor_update": "{ref}: {what}",
  "ratecard.expiring": "Rate card {name} expires on {date}",
  "report.ready": "Report {name} ({format}) is ready to download",
  "followup.review": "A follow-up is waiting for your approval: {subject}",
  "followup.reminder": "Follow-up due: {subject}",
  "followup.reply": "Client replied on {ref}: {label}",
  "remark.mention": "{from} mentioned you on {ref}",
};
export function renderNotification(type: string, params: Record<string, unknown> = {}) {
  return (T[type] ?? type).replace(/\{(\w+)\}/g, (_, k) => String(params[k] ?? ""));
}
