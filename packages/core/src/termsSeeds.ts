import type { TermsAudience, TermsGroup } from "./terms";
/**
 * The first setup of the terms library. It is copied once into the organisation's own library and is ordinary data from then on:
 * every text, condition and template can be changed, switched off or removed there. The application never reads these texts again.
 */
export interface ClauseSeed { key: string; title: string; body: string; section: string; mandatory?: boolean; audience?: TermsAudience; when?: TermsGroup; topics?: Record<string, string>; /** Ready to use, or a draft that somebody has to review first */ review?: boolean }
export interface TemplateSeed { key: string; name: string; description: string; when: TermsGroup; priority: number; fallback?: boolean; audience?: TermsAudience; clauses: string[]; review?: boolean }
export interface RuleSeed { key: string; name: string; description: string; when: TermsGroup; priority: number; include: string[]; set?: { advancePercent?: string } }

const is = (fact: string, ...values: string[]) => ({ fact, op: "is" as const, values });
const all = (...items: TermsGroup["items"]): TermsGroup => ({ match: "all", items });
const MR = is("industry", "market-research");

export const CLAUSE_SEEDS: ClauseSeed[] = [
  { key: "mr-pricing", section: "Pricing and Costing", title: "Pricing basis", body: "Pricing is based on the project specifications provided at the time of bidding." },
  { key: "mr-changes", section: "Project Changes", title: "Changes to the specifications", body: "Any changes to target audience, methodology, questionnaire/discussion guide length, sample size, quotas, or timelines may result in revised costs and timelines." },
  { key: "mr-feasibility", section: "Feasibility", title: "Feasibility estimates", body: "Feasibility estimates are indicative and subject to actual respondent availability and incidence rates." },
  { key: "mr-incentives", section: "Pricing and Costing", title: "Respondent incentives", body: "Respondent incentives are included only where specifically mentioned in the proposal." },
  { key: "mr-tax", section: "Taxation", title: "Taxes", body: "All quoted costs are exclusive of GST and other applicable taxes.", mandatory: true },
  { key: "mr-timelines", section: "Timelines", title: "Project timelines", body: "Project timelines are subject to timely approvals and receipt of all project materials." },
  { key: "mr-cancellation", section: "Cancellation", title: "Cancellation or postponement", body: "Cancellation or postponement after project initiation may result in charges for completed work and committed fieldwork costs.", mandatory: true },
  { key: "mr-release", section: "Deliverables", title: "Release of deliverables", body: "Data and final deliverables will be released upon clearance of outstanding payments.", mandatory: true },
  { key: "mr-confidentiality", section: "Confidentiality", title: "Confidentiality", body: "All project-related information will be treated as confidential by both parties.", mandatory: true },
  { key: "mr-topup", section: "Pricing and Costing", title: "Full sample and top-up", body: "The quoted prices are based on a thorough consideration of full sample engagement for {{company_name}}. In the case of a top-up sample, our team will re-evaluate the CPI and feasibility." },
  { key: "quant-oe", section: "Pricing and Costing", title: "Open-ended questions", body: "For CAWI surveys, pricing is based on a maximum of 0–3 open-ended (OE) questions. Additional OE questions may incur extra charges.", when: all(is("methodology", "Online survey (CAWI)")) },
  { key: "quant-ir", section: "Feasibility", title: "Incidence rate", body: "Pricing is based on the agreed incidence rate (IR). If the actual IR falls below 5%, a PMF of USD 500 may apply, subject to client approval." },
  { key: "quant-rejections", section: "Deliverables", title: "Raw data for rejections", body: "Raw data is required to validate rejections. If not provided, the respondent incentive value will be charged." },
  { key: "advance", section: "Advance Payment", title: "Advance payment", body: "{{advance_percentage}} advance payment is required prior to project commencement.", mandatory: true, topics: { advance: "required" } },
  { key: "gen-scope", section: "Project Scope", title: "Scope of the quotation", body: "The price covers the scope stated in the quotation. Work beyond it is quoted separately and starts after written approval." },
  { key: "gen-levels", section: "Deliverables", title: "Service levels", body: "Service levels and response times are as stated in the statement of work." },

  { key: "it-scope", review: true, section: "Project Scope", title: "Scope and change requests", body: "The price covers the functions described in the agreed specification. Changes are estimated separately and start after written approval by the client." },
  { key: "it-acceptance", review: true, section: "Deliverables", title: "Acceptance of deliveries", body: "The client tests each delivery within 10 working days. A delivery counts as accepted when no written list of defects is received within this time." },
  { key: "it-access", review: true, section: "Timelines", title: "Access and materials", body: "The timeline depends on timely access to the client's systems, test data, content and contact persons." },
  { key: "it-ip", review: true, section: "Intellectual Property", title: "Rights to the software", body: "Rights to the work made for the client pass to the client after full payment. Libraries and tools that existed before remain the property of their owners." },
  { key: "it-support", review: true, section: "Support and Maintenance", title: "Support after delivery", body: "Defects reported within 30 days of acceptance are corrected at no extra cost. Support after this period is covered by a separate agreement." },
  { key: "it-third", review: true, section: "Pricing and Costing", title: "Third-party costs", body: "Licences, hosting, domains and other third-party services are not included unless the quotation lists them." },
  { key: "dm-budget", review: true, section: "Pricing and Costing", title: "Advertising budget", body: "Advertising budgets are paid by the client directly to the platforms and are not part of the quoted fee unless the quotation says so." },
  { key: "dm-results", review: true, section: "Other Commercial Conditions", title: "Results", body: "Reach, rankings, leads and sales depend on third-party platforms and the market and cannot be guaranteed." },
  { key: "dm-approvals", review: true, section: "Timelines", title: "Content approval", body: "Content is published after approval by the client. Late approvals move the publishing dates." },
  { key: "dm-access", review: true, section: "Data Protection", title: "Accounts and access", body: "The client keeps ownership of all accounts and grants the access needed for the work." },
  { key: "fin-records", review: true, section: "Project Scope", title: "Records from the client", body: "The work is based on the records provided by the client, who remains responsible for their completeness and accuracy." },
  { key: "fin-deadlines", review: true, section: "Timelines", title: "Filing deadlines", body: "Filing dates can only be met when all documents arrive by the agreed cut-off date." },
  { key: "fin-scope", review: true, section: "Liability", title: "No legal or investment advice", body: "The services do not include legal or investment advice unless the quotation says so." },

  { key: "v-quality", audience: "VENDOR", review: true, section: "Deliverables", title: "Quality of the work", body: "The vendor guarantees that all deliveries meet the agreed quality standards and replaces rejected work at no extra cost." },
  { key: "v-confidentiality", audience: "VENDOR", review: true, section: "Confidentiality", title: "Confidentiality", body: "The vendor shall not contact or identify the end client and shall keep all study materials confidential.", mandatory: true },
  { key: "v-data", audience: "VENDOR", review: true, section: "Data Protection", title: "Personal data", body: "The vendor collects and processes personal data in line with applicable data protection law and only for this project." },
  { key: "v-po", audience: "VENDOR", review: true, section: "Payment Terms", title: "Purchase order and invoice", body: "Work starts only after a purchase order was issued. Invoices must quote the purchase order number.", when: all(is("document", "PO")) },
  { key: "v-quote", audience: "VENDOR", review: true, section: "Pricing and Costing", title: "Quotation", body: "Your quotation should state all costs. Costs that are not listed cannot be invoiced later without written approval.", when: all(is("document", "RFQ")) },
];
export const TEMPLATE_SEEDS: TemplateSeed[] = [
  { key: "mr-general", name: "Market Research: general terms", description: "Applies to every market research project.", when: all(MR), priority: 10, clauses: ["mr-pricing", "mr-changes", "mr-feasibility", "mr-incentives", "mr-tax", "mr-timelines", "mr-cancellation", "mr-release", "mr-confidentiality", "mr-topup"] },
  { key: "mr-quant", name: "Market Research: quantitative terms", description: "Added for quantitative studies. The clause on open-ended questions comes in for CAWI only.", when: all(MR, is("studyType", "quantitative")), priority: 20, clauses: ["quant-oe", "quant-ir", "quant-rejections"] },
  { key: "general", name: "General service terms", description: "Used while no other template fits the bid.", when: all(), priority: 90, fallback: true, clauses: ["gen-scope", "gen-levels", "mr-tax", "mr-confidentiality"] },
  { key: "it", review: true, name: "IT and software development terms", description: "Example to review and complete before it is published.", when: all(is("industry", "it-software-development")), priority: 10, clauses: ["it-scope", "it-acceptance", "it-access", "it-ip", "it-support", "it-third", "mr-tax", "mr-confidentiality"] },
  { key: "dm", review: true, name: "Digital marketing terms", description: "Example to review and complete before it is published.", when: all(is("industry", "digital-marketing")), priority: 10, clauses: ["gen-scope", "dm-budget", "dm-results", "dm-approvals", "dm-access", "mr-tax", "mr-confidentiality"] },
  { key: "fin", review: true, name: "Finance and accounting terms", description: "Example to review and complete before it is published.", when: all(is("industry", "finance-accounting")), priority: 10, clauses: ["gen-scope", "fin-records", "fin-deadlines", "fin-scope", "mr-tax", "mr-confidentiality"] },
  { key: "vendor", review: true, audience: "VENDOR", name: "Vendor terms", description: "Goes with requests for quotation and purchase orders after it is published. Clients never receive it.", when: all(), priority: 10, clauses: ["v-quote", "v-po", "v-quality", "v-confidentiality", "v-data"] },
];
export const RULE_SEEDS: RuleSeed[] = [
  { key: "advance", name: "Advance payment for qualitative, CATI and face-to-face", description: "Adds the advance payment clause and sets 50% advance in the price of the bid.", priority: 50, include: ["advance"], set: { advancePercent: "50" },
    when: all(MR, { match: "any", items: [is("studyType", "qualitative"), is("methodology", "Telephone survey (CATI)", "Face-to-face survey (CAPI)", "Paper survey (PAPI)")] }) },
];
export const PRICING_METHODS = ["Fixed price", "Cost per interview (CPI)", "Per unit", "Hourly rate", "Daily rate", "Monthly retainer", "Milestones", "Time and material"];
export const SAMPLE_TYPES = ["Full sample", "Top-up sample", "Boost sample", "Client list", "River sample"];
