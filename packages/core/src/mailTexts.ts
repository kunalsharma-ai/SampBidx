/**
 * Ready-made wording for quotation and follow-up e-mails. People add these to a message and change them as they like.
 * Everything here is fixed text written in advance; {{placeholders}} are filled from the bid when the message is sent.
 */
export type MailTextUse = "quotation" | "followup";
export interface MailSnippet { key: string; group: string; label: string; text: string; uses: MailTextUse[] }

const both: MailTextUse[] = ["quotation", "followup"];
export const MAIL_SNIPPETS: MailSnippet[] = [
  { key: "thanks", group: "Opening", label: "Thank you for the request", uses: ["quotation"], text: "Thank you for giving us the opportunity to quote for {{project_name}}. We appreciate your trust in our team." },
  { key: "partnership", group: "Opening", label: "Continued partnership", uses: both, text: "We value our working relationship and look forward to supporting {{client_name}} on this project as well." },
  { key: "hope", group: "Opening", label: "Polite reminder", uses: ["followup"], text: "I hope you are doing well. I am writing about the quotation we shared with you for {{project_name}}." },
  { key: "best_price", group: "Price", label: "Our best price", uses: both, text: "The rates offered are our best prices for the specifications you shared, with no hidden charges." },
  { key: "target_price", group: "Price", label: "Ask for a target price", uses: both, text: "If you are working to a specific budget, please share your target price and we will do our best to meet it." },
  { key: "volume", group: "Price", label: "Volume discount", uses: both, text: "We will be glad to review our rates for a larger sample size or for several projects awarded together." },
  { key: "advance", group: "Price", label: "Advance payment", uses: both, text: "Fieldwork starts after we receive your confirmation and the advance payment stated in the quotation. The balance is invoiced on completion." },
  { key: "validity", group: "Dates", label: "Offer validity", uses: both, text: "This quotation is valid until {{validity}}. Please confirm before this date so that we can hold the prices and the feasibility for you." },
  { key: "start", group: "Dates", label: "Quick start", uses: both, text: "We are ready to start as soon as we receive your approval, the final questionnaire and the quota plan." },
  { key: "deadline", group: "Dates", label: "Ask for the decision date", uses: both, text: "Could you please let us know when you expect to make a decision, so that we can plan the fieldwork team for you?" },
  { key: "quality", group: "Assurance", label: "Quality checks", uses: both, text: "Every complete passes our quality checks for duplicate respondents, speeding and inconsistent answers before it is delivered to you." },
  { key: "privacy", group: "Assurance", label: "Data protection", uses: both, text: "All respondent data is handled confidentially and in line with the applicable data protection laws." },
  { key: "feasibility", group: "Assurance", label: "Feasibility note", uses: both, text: "The feasibility is based on the incidence and interview length you shared. If either of them changes, we will update the numbers for you straight away." },
  { key: "best_efforts", group: "Assurance", label: "Best efforts countries", uses: both, text: "For the countries marked \"Best efforts\" we will deliver as many completes as possible, and you pay only for the completes delivered." },
  { key: "call", group: "Next step", label: "Offer a call", uses: both, text: "I would be happy to walk you through the quotation in a short call. Please suggest a time that suits you." },
  { key: "changes", group: "Next step", label: "Offer changes", uses: both, text: "If you would like to change the sample size, the countries or the timeline, please tell us and we will send a revised quotation." },
  { key: "confirm", group: "Next step", label: "How to confirm", uses: both, text: "To go ahead, simply reply to this e-mail with your confirmation or purchase order." },
  { key: "pdf", group: "Next step", label: "PDF attached", uses: both, text: "The complete quotation with all terms and conditions is attached as a PDF for your records." },
];

export interface FollowUpText { key: string; name: string; subject: string; body: string }
const hello = "Dear {{contact_name}},\n\n", bye = "\n\nKind regards,\n{{sender_name}}\n{{company_name}}";
const T = (key: string, name: string, subject: string, text: string): FollowUpText => ({ key, name, subject, body: hello + text + bye });
export const FOLLOW_UP_TEXTS: FollowUpText[] = [
  T("gentle", "Gentle reminder", "Following up: {{project_name}} ({{bid_ref}})", "I hope you are well. I wanted to check whether you had a chance to review our quotation {{bid_ref}} for {{project_name}}.\n\nFor your convenience, a summary is included below. Please let me know if you have any questions."),
  T("second", "Second reminder", "Your feedback on quotation {{bid_ref}}", "I am following up on our quotation for {{project_name}}, which we sent on {{quote_date}}. Your feedback would help us to plan the project for you.\n\nIf something is missing or unclear, I will be glad to help."),
  T("call", "Offer a short call", "A short call about {{project_name}}?", "Would a short call help you to review our quotation {{bid_ref}}? I can explain the approach, the feasibility and the timeline in about ten minutes.\n\nPlease suggest a time that suits you and I will send an invitation."),
  T("budget", "Budget and price", "{{project_name}}: can we help with the budget?", "I wanted to ask whether our quotation {{bid_ref}} fits your budget for {{project_name}}.\n\nIf you have a target price, please share it. We can look at the sample size, the countries or the timeline to find a good solution for you."),
  T("expiring", "Offer ends soon", "Quotation {{bid_ref}} is valid until {{validity}}", "This is a friendly note that our quotation for {{project_name}} is valid until {{validity}}.\n\nPlease confirm before this date so that we can hold the prices and the feasibility for you. If you need more time, let me know and we will check an extension."),
  T("decision", "Ask for the decision date", "{{project_name}}: when do you plan to decide?", "Could you please let me know where {{project_name}} stands on your side and when you expect to make a decision?\n\nThis helps us to keep our panel and the project team available for you."),
  T("ready", "Ready to start", "We are ready to start {{project_name}}", "Our team is ready to start {{project_name}} as soon as we receive your approval.\n\nTo go ahead, simply reply to this e-mail with your confirmation or purchase order, and we will send the project plan."),
  T("feasibility", "Feasibility confirmed", "{{bid_ref}}: feasibility and next steps", "We have kept our quotation for {{project_name}} up to date and you can still find the feasibility for each country below.\n\nIf your specifications have changed, please send us the latest version and we will update the quotation for you."),
  T("on_hold", "Project on hold?", "Is {{project_name}} still planned?", "I have not heard back about {{project_name}} and wanted to ask whether the project is still planned.\n\nIf it is on hold, just let me know and I will pause these reminders and contact you at a better time."),
  T("last", "Closing the file", "Closing our file for {{bid_ref}}", "As I have not heard from you about {{project_name}}, I will close our file for now so that I do not fill your inbox.\n\nOur offer to help remains open. If the project comes back, reply to this e-mail at any time and we will pick it up right away."),
];

const SIGN_OFF = /^((kind|best|warm|many)\s+(regards|wishes|thanks)|regards|sincerely|yours (sincerely|faithfully)|thank you|thanks)\s*,?\s*(\n|$)/i;
/** Splits a letter into its text and its closing ("Kind regards, ..."), so that tables can stand between them. */
export function splitClosing(body: string): { main: string; closing: string } {
  const parts = body.trim().split(/\n\s*\n/); const last = parts[parts.length - 1] ?? "";
  return parts.length > 1 && last.length < 300 && SIGN_OFF.test(last) ? { main: parts.slice(0, -1).join("\n\n"), closing: last } : { main: body.trim(), closing: "" };
}
/** Adds a ready-made paragraph before the closing of a letter. */
export function addToLetter(body: string, text: string): string {
  const { main, closing } = splitClosing(body);
  return [main, text, closing].filter(Boolean).join("\n\n");
}
