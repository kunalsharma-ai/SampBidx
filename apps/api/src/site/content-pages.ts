import type { SiteData } from "@sampbidx/core";
import { ABOUT, SECURITY, GROUP_PAGES, INDUSTRIES, pageOf } from "./content-solutions";

/** One entry that ships with SampBidx. The Console can change every one of them; only untouched ones follow this file. */
export interface Built { kind: string; key: string; data: SiteData }
export const e = (kind: string, key: string, data: SiteData): Built => ({ kind, key, data });
const shot = (n: string) => `/site/screens/${n}.webp`;
const btn = (label: string, href: string, look: "main" | "soft" | "plain" = "soft") => ({ label, href, look });
const pt = (title: string, text = "") => ({ title, text });

const DEMO = "/book-a-demo", NEW = "Create Your Free Account";
/**
 * The homepage of the second design (January 2027). The keys are new on purpose: on a website that is already running,
 * the sections of the first design move to the archive once and stay there to be read or restored (see RETIRED).
 */
const SECTIONS: Built[] = [
  e("SECTION", "front-hero", { layout: "hero", eyebrow: "", title: "Smarter Bidding. Stronger Business Decisions.", text: "Bring your bidding operations, business opportunities, client relationships, vendor coordination, and decision-making into one structured digital workspace with SampBidx.", buttons: [btn(NEW, "/signup", "main"), btn("Book a Free Demo", DEMO), btn("Explore SampBidx", "#usps", "plain"), btn("Watch SampBidx Film", "#film", "plain")], image: "" }),
  e("SECTION", "front-facts", { layout: "strip", title: "What is inside", points: [pt("One record per bid", "from the request to the result"), pt("3 workspaces", "for Super Admins, Bid Managers and Bid Executives"), pt("11 quotation designs", "as PDF or Word"), pt("247 services", "in 22 industries, each with its own questions")] }),
  e("SECTION", "front-film", { layout: "film", title: "Experience the SampBidx Difference.", text: "Forty-one seconds: requests fly in from everywhere, find their place, and turn into the application you work in. With sound, when you want it." }),
  e("SECTION", "front-usps", { layout: "usps", title: "Twelve reasons teams move their bids here", text: "Turn a tile over to see what is behind it, and open the screen where it happens.", buttons: [btn("See all features", "/features")] }),
  e("SECTION", "front-workspaces", { layout: "workspaces", title: "One bid, a workspace for everyone who works on it", text: "The records are the same for all. What opens first, what is visible and what can be decided follow the person.", buttons: [btn("See team management", "/features/team-management")] }),
  e("SECTION", "front-showcase", { layout: "showcase", title: "The real screens, filled with an invented company", text: "Every picture comes from the application itself. Open one to look at the details.", buttons: [btn("Take the full product tour", "/product-tour")] }),
  e("SECTION", "front-modules", { layout: "modules", title: "Six modules that share one record", text: "A price set in one of them is the same price in all the others." }),
  e("SECTION", "front-workflow", { layout: "workflow", title: "Follow one bid from request to result", text: "Eleven steps. Choose one to see who does it and what they see.", buttons: [btn("Read every step", "/how-it-works")] }),
  e("SECTION", "front-solutions", { layout: "solutions", title: "Made for the way your industry quotes", text: "The form, the units and the terms follow what you sell.", buttons: [btn("All solutions", "/solutions")] }),
  e("SECTION", "front-ecosystem", { layout: "family", title: "One ecosystem. Multiple business possibilities.", text: "SampBidx works on its own. Together with the other Samp applications, requests come in and won bids move on without being typed again." }),
  e("SECTION", "front-pricing", { layout: "pricing", title: "Start small, grow when you win", buttons: [btn("Compare plans", "/pricing")] }),
  e("SECTION", "front-faq", { layout: "faq", title: "Good to know before you start", buttons: [btn("All questions", "/faq"), btn("Open the Help Centre", "/help", "plain")] }),
  e("SECTION", "front-closing", { layout: "closing", title: "Bring one of your own requests", text: "In a demo we take a request like the ones you receive and follow it through SampBidx together. Or open an account and try it yourself.", buttons: [btn("Book a Free Demo", DEMO, "main"), btn("Create My Free Account", "/signup")] }),
];

const GROUPS: Built[] = ([
  ["bids", "Bid Management", "Every request gets a number, an owner and a deadline, and keeps its whole history in one place.", "file-text", "bid-dashboard", true],
  ["quotes", "Pricing Management", "From cost to a designed quotation, with approval before anything reaches the client.", "tag", "bid-pricing", true],
  ["clients", "Client Management", "One list of clients with contacts, owners, history and value.", "building", "clients", true],
  ["vendors", "Vendor Management", "Ask, compare, negotiate and order from the vendors that fit.", "truck", "quotation-compare", true],
  ["team", "Team Management", "Everybody knows what is theirs, and managers see where help is needed.", "users", "workload", true],
  ["insight", "Analytics and Reporting", "Numbers that come from the records themselves, with the bids behind every figure.", "chart", "analytics", true],
  ["contact", "Follow-ups and e-mail", "Send, plan and remember every contact with a client.", "mail", "follow-ups", false],
  ["setup", "Access and settings", "Your lists, your rules, your look. Changed on the screen, not in code.", "settings", "access", false],
] as const).map(([k, title, text, icon, screen, module]) => e("FEATURE_GROUP", `group-${k}`, { title, text, icon, image: "", screen: `screen-${screen}`, module, related: GROUP_PAGES[k].related, ...pageOf(GROUP_PAGES[k]) }));

const feature = (key: string, group: string, title: string, text: string, icon: string, points: string[], needs: string[], home = false) => e("FEATURE", `feature-${key}`, { title, text, group: `group-${group}`, icon, points, needs, home });
const FEATURES: Built[] = [
  feature("one-record", "bids", "One record per bid", "The request, the specification, the price, the quotation and the result stay together under one number.", "layers", ["Bid number from the first minute", "Files and notes on the bid", "Complete history of every change"], ["bids"], true),
  feature("rfq", "bids", "RFQ intake", "Paste a client's e-mail and SampBidx fills in what it can read: countries, sample, audience, deadline.", "inbox", ["From e-mail text, by hand or from a file", "Warns about possible duplicates", "New requests wait in one list"], ["rfqs"], true),
  feature("countries", "bids", "Multi-country specifications", "Plan sample, length and audience per country, and change one value for all of them at once.", "globe", ["Table with one row per country", "Lock a country against changes", "Mark a country as best effort or not quoted"], ["bids"]),
  feature("services", "bids", "Forms that follow the service", "An online survey is counted in completes, a focus group in groups. The form, the price and the PDF follow.", "shuffle", ["Surveys, groups, interviews, communities and more", "Own methods through Master Data"], ["bids"]),
  feature("tat", "bids", "Deadlines and turnaround time", "A clock starts with every request and warns before time runs out. Extensions need a reason.", "calendar-check", ["Working hours and holidays count", "Reminders before the deadline", "TAT report"], ["tat"], true),
  feature("drafts", "bids", "Drafts that save themselves", "A half-finished bid form is still there tomorrow.", "history", ["Saved while you type", "One editor at a time, visible to everybody"], ["bids"]),
  feature("bid-import", "bids", "Bid import", "Bring in bids from Excel or CSV. Every row is checked before it is saved.", "layers", ["Preview before saving", "Report of every row"], ["bid_import"]),
  feature("feasibility", "bids", "Feasibility", "Bring together what your own panel and your vendors can deliver per country, with overlap taken into account.", "check-circle", ["Own, vendor and mixed sources", "Totals per country"], ["feasibility"]),
  feature("change-orders", "bids", "Change orders", "When the scope changes after the award, price the difference, get it approved and let the client accept it.", "repeat", ["New price for the changed scope", "Client acceptance on record"], ["change_orders"]),
  feature("pdf", "quotes", "Quotation as PDF or Word", "Choose one of eleven designs with your logo and the client's. Totals are written in words too.", "file-text", ["Eleven designs", "Your colours, logo and terms", "PDF and Word"], ["pdf_documents"], true),
  feature("pricing", "quotes", "Pricing and costing", "Cost, margin, fees, tax and advance payment in one table. Hidden values are removed by the server, not only from the screen.", "calculator", ["Margin and markup", "Minimum and set-up fees", "Tax and advance payment"], ["bids"]),
  feature("rate-cards", "quotes", "Rate cards", "Upload your price list once. Prices follow length, incidence, country and sample.", "layers", ["Excel, CSV, Word, HTML or PDF with real text", "Versions and approval", "One card per service"], ["rate_cards"]),
  feature("vendor-pricing", "quotes", "Vendor-assisted pricing", "Ask several vendors for a price, compare the answers and build your own price on the one you choose.", "percent", ["Each vendor gets an own request and link", "The client's name is checked for before sending", "A person chooses, never the software"], ["vendor_pricing"]),
  feature("versions", "quotes", "Quotation versions", "Each revision keeps its own number, price and document, so everybody knows which one the client has.", "history", ["Every version stays readable", "Changes after approval need a new approval"], ["bids"]),
  feature("approvals", "quotes", "Internal approval", "Nothing goes out unapproved, and nobody approves their own work.", "shield", ["Approve, return or reject with a comment", "Decision history"], ["approvals"], true),
  feature("submissions", "quotes", "Submission tracking", "Which quotation went to which client, how, when, and what came back.", "send", ["E-mail, portal or by hand", "Proof of submission", "Client response"], ["submissions"]),
  feature("portal", "quotes", "Client portal", "A secure link where a client reads, accepts, rejects or asks for a change.", "globe", ["No account needed for the client", "Purchase order upload"], ["client_portal"]),
  feature("terms", "quotes", "Terms and contracts", "A library of approved clauses for quotations, and agreements with renewal alerts.", "file-text", ["Mandatory clauses stay in", "Expiry alerts for contracts"], ["terms"]),
  feature("client-list", "clients", "Client directory", "Companies with contacts, currency, payment terms, papers and logo.", "building", ["Contacts for To, CC and BCC", "Duplicate check", "Import from Excel or CSV"], ["clients"], true),
  feature("client-classes", "clients", "Client classification", "Clients are classed by rules you set, and every class shows its reason.", "star", ["Automatic classes", "Own rules and limits", "Set by hand with a reason"], ["client_intelligence"]),
  feature("client-history", "clients", "Client-wise bid history", "Earlier quotations, discussions and results of a client before you quote again.", "history", ["Won and lost bids", "Earlier prices, for people who may see them"], ["client_history"]),
  feature("ownership", "clients", "Relationship ownership", "Every client and bid names the person who brought the business, with a dated handover when that changes.", "briefcase", ["Shared credit", "Ownership history"], ["rp_ownership"]),
  feature("client-onboarding", "clients", "Client and vendor onboarding", "New partners fill in your form. You check it and add them with one step.", "user-plus", ["Shareable form", "Documents included", "Review before anything is added"], ["client_onboarding"]),
  feature("vendor-list", "vendors", "Vendor directory", "Vendors with countries, methods, capabilities and contacts.", "truck", ["Categories and capabilities", "Priority per vendor", "Import and bulk changes"], ["vendors"], true),
  feature("procurement", "vendors", "Vendor requests and orders", "Send a request without the client's name, compare the answers and issue the purchase order.", "shuffle", ["Vendors answer through a link", "Side-by-side comparison", "Negotiation and purchase orders"], ["procurement"]),
  feature("vendor-score", "vendors", "Vendor performance", "A score from answers, speed and quality, with the history behind it.", "trending-up", ["Evaluations after a project", "Ranking and comparison"], ["vendor_performance"]),
  feature("vendor-rates", "vendors", "Vendor rate history", "See what a vendor asked before, by country, next to the new quotation.", "chart", ["Earlier prices by country"], ["vendor_rate_history"]),
  feature("assignment", "team", "Bid assignment", "Give a bid to a person or team. They are told at once.", "send", ["Reassign with history", "Unassigned bids stand out"], ["rfq_assignment"], true),
  feature("workload", "team", "Workload balancing", "Open work against what each person can carry, with a suggestion for who has room.", "scale", ["Counts priority and deadline", "Suggestions by fixed rules, you decide"], ["workload"]),
  feature("work-status", "team", "Employee work status", "Finished bids, costings and follow-ups per person and day, counted from the records. No tracking of keys or mouse.", "gauge", ["Live overview", "Targets and leave", "Reports as Excel or PDF"], ["work_status"], true),
  feature("scorecards", "team", "Scorecards and recognition", "Results per person with targets, leaderboard and badges.", "star", ["Weights you choose", "Final rankings are frozen", "Commissions and incentives"], ["rp"]),
  feature("tasks", "team", "Personal task lists", "Everybody starts the day with their own bids, deadlines and follow-ups.", "check-circle", ["Sorted by urgency", "One click to the bid"], ["rfqs"]),
  feature("bid-dash", "insight", "Bid Dashboard", "Every bid from receipt to result, with values, trends and the ones that need attention.", "gauge", ["Choose any period", "Open the bids behind a number"], ["bid_dashboard"], true),
  feature("bi", "insight", "Business intelligence", "Bids, vendors, costs, revenue, turnaround, people and clients on pages of their own.", "chart", ["Compare with the period before", "Saved views", "Excel, CSV and PDF"], ["bi", "bi_overview"]),
  feature("won-lost", "insight", "Won and lost analysis", "Why bids are won and lost: by reason, client, country and method.", "percent", ["Reasons recorded with the result"], ["lost_analysis"]),
  feature("reports", "insight", "Reports", "Ready reports and a builder for your own, on a schedule if you like.", "file-text", ["Build and save your own", "Sent on schedule"], ["reports"]),
  feature("revenue", "insight", "Revenue tracking", "Confirmed, invoiced and collected money of won bids.", "trending-up", ["Per client, person and period"], ["rp_revenue"]),
  feature("email", "contact", "E-mail through your own server", "Quotations leave through your company's mail server, with your address and signature.", "mail", ["Works with any SMTP provider", "Delivery log", "Templates with your design"], ["smtp"], true),
  feature("follow-ups", "contact", "Follow-ups", "Plan the next contact for every quotation, so none goes quiet.", "repeat", ["Reminders before they are due", "Ready-made texts"], ["follow_up_tasks"], true),
  feature("schedule", "contact", "Scheduled sending", "Prepare a quotation now and send it in the client's morning.", "calendar", ["Time zones, working hours and holidays"], ["scheduling"]),
  feature("notifications", "contact", "Notifications", "Assignments, approvals and deadlines reach the right person.", "bell", ["In the application and by e-mail", "Quiet hours"], ["notifications"]),
  feature("chat", "contact", "Team chat with SampConnect", "Open your team's chat from inside SampBidx, also about one bid.", "users", ["Already signed in", "Chat directory by role"], ["sampconnect"]),
  feature("access", "setup", "Roles and permissions", "Decide per person what they can view, create, edit, approve or export. The server checks every request.", "lock", ["Three roles and ready-made templates", "Access until a date", "History of every change"], ["users"], true),
  feature("master-data", "setup", "Master Data", "The lists behind every dropdown, filled from the start and open to your own entries.", "database", ["Industries, methods, places and more", "Add an entry from inside a form", "Import from Excel"], ["master_data"]),
  feature("studio", "setup", "Templates and Design Studio", "Themes for the application, designs for e-mails and documents, and looks for festivals.", "palette", ["Your brand in e-mails and PDFs", "Light and dark mode"], ["design_studio"], true),
  feature("workflows", "setup", "Workflow automation", "Build small rules: when this happens, do that. No code.", "zap", ["Triggers, conditions and delays"], ["workflows"]),
  feature("audit", "setup", "Activity history", "Who did what and when, for the whole organisation.", "history", ["Search and filters", "Archive instead of delete"], ["audit"]),
  feature("company", "setup", "Company Setup", "Profile, offices, time zone, currency, plan, usage and invoices in one place.", "building", ["Guided setup in eight steps", "Usage and limits at a glance"], ["company_setup"]),
  feature("integrations", "setup", "Integrations", "Connect SampForce, SampTrek, onboarding forms and your own systems.", "plug", ["Webhooks and API", "Log of every exchange"], ["sampforce"]),
];

const usp = (k: string, title: string, text: string, icon: string, image: string, href: string, points: string[], needs: string[]) => e("USP", `reason-${k}`, { title, text, problem: "", points, icon, image: shot(image), href, needs });
const USPS: Built[] = [
  usp("industries", "Multi-Industry Bidding Support", "Market research, digital marketing, IT and development, finance and accounts, SaaS: the form asks what the industry needs, and prices use its units.", "globe", "new-bid", "/solutions", ["247 services in 22 industries", "Questions, units and terms per industry", "Add your own services"], ["bids"]),
  usp("bids", "Centralized Bid Management", "Every request becomes one record with a number, an owner and a deadline. Everything that follows is kept on it.", "layers", "bid-dashboard", "/features/bid-management", ["Duplicates are pointed out", "The next step is always on top"], ["bid_dashboard"]),
  usp("clients", "Client Management", "Contacts, terms, owner and every earlier bid of a client, side by side with the request in front of you.", "building", "client-360", "/features/client-management", ["Classes with their reason", "History of quotes and results"], ["clients"]),
  usp("vendors", "Vendor Management", "Ask several vendors at once. Each gets a request of their own that does not name your client.", "truck", "quotation-compare", "/features/vendor-management", ["Answers in the same structure", "Score with reasons, decision by you"], ["vendors"]),
  usp("pricing", "Smart Pricing Management", "Prices from approved rate cards or vendor quotations, with cost, margin, fees and tax in one table.", "calculator", "bid-pricing", "/features/quotation-management", ["Says which rate was used and why", "Margins only for people who may see them"], ["rate_cards"]),
  usp("workspaces", "Structured Team Workspaces", "A Super Workspace for the whole organisation, one for Bid Managers and one for Bid Executives. Each opens with what that person needs first.", "users", "manager-home", "/features/team-management", ["Own start page per role", "The same records underneath"], ["dashboard"]),
  usp("performance", "Bid Performance Visibility", "Win rate, turnaround, value and reasons for lost bids. Open any figure to see the bids it counts.", "chart", "won-lost", "/features/analytics-and-reporting", ["Compare with the period before", "Excel, CSV and PDF"], ["bi"]),
  usp("rfq", "Centralized RFQ Management", "Paste an e-mail, open a file or import a list. New requests wait in one place until somebody owns them.", "inbox", "rfq", "/features/bid-management", ["Reads what the e-mail says", "Turnaround clock from the first minute"], ["rfqs"]),
  usp("followups", "Follow-up Management", "Plan the next contact when you send the offer. Overdue ones come first, with a ready text at hand.", "repeat", "follow-ups", "/features/follow-ups-and-email", ["Reminders before they are due", "Linked to the bid and the client"], ["follow_up_tasks"]),
  usp("workflow", "Business Workflow Control", "Your stages, your approval rules. Nothing leaves without the person who has to agree, and nobody approves their own work.", "shield", "approvals", "/features/quotation-management", ["Approve, return or reject with a comment", "A changed price needs a new approval"], ["approvals"]),
  usp("configuration", "Centralized Configuration", "The lists behind every form, filled from the start and open to your own entries. Change them on the screen, not in code.", "database", "master-data", "/features/access-and-settings", ["Import from Excel", "Every change in the history"], ["master_data"]),
  usp("scale", "Scalable Operations", "From one team to a group of companies. Each organisation works in a workspace of its own, with its own people, rules and look.", "trending-up", "people", "/solutions", ["Separate data per organisation", "People, teams and departments"], ["users"]),
];

const STEPS: Built[] = ([
  ["receive", "Receive an RFQ", "A client's request comes in by e-mail, by phone, from a file or from SampForce.", ["Paste the e-mail and let SampBidx read it", "Possible duplicates are pointed out"], "inbox", "Bid Executive or Bid Manager", "rfq", ["rfqs"]],
  ["create", "Create the bid", "The request becomes a bid with a number, a client and a contact person.", ["The number is there before you type", "The form saves itself as a draft"], "file-text", "Bid Executive or Bid Manager", "new-bid", ["bids"]],
  ["specify", "Record the specification", "Service, countries, sample, length and audience. The form asks only what the service needs.", ["One row per country", "One value for all countries at once"], "globe", "Bid Executive", "bid-countries", ["bids"]],
  ["assign", "Assign the team", "The Bid Manager gives the bid to a person or team, with the workload in view.", ["The new owner is told at once", "Reassigning keeps the history"], "users", "Bid Manager", "workload", ["rfq_assignment"]],
  ["review", "Review requirements", "The owner checks feasibility and asks vendors where needed.", ["Vendors answer through a link, without the client's name", "Answers are compared side by side"], "check-circle", "Bid Executive", "vendor-dashboard", ["vendors"]],
  ["quote", "Prepare the quotation", "Prices come from your rate card or are entered by hand, with fees, tax and terms.", ["Margin in view, for people who may see it", "Eleven designs for the document"], "calculator", "Bid Executive", "bid-pricing", ["bids"]],
  ["approve", "Get internal approval", "The manager reads the quotation and approves it or sends it back with a comment.", ["Nobody approves their own work", "A change after approval needs a new approval"], "shield", "Bid Manager", "approvals", ["approvals"]],
  ["submit", "Submit the quotation", "Send it by e-mail from your own address, now or at a planned time, or record how it was handed over.", ["To, CC and BCC per bid", "Proof of what was sent and when"], "send", "Bid Executive", "bid-pdf", ["submissions"]],
  ["follow", "Follow up with the client", "Plan the next contact. SampBidx reminds you before it is due.", ["Ready-made messages", "Overdue contacts come first"], "repeat", "Bid Executive", "follow-ups", ["follow_up_tasks"]],
  ["result", "Record the result", "Won, partly won or lost, with the reason and the awarded value.", ["A won bid can move on to SampTrek", "A lost bid teaches the next one"], "star", "Bid Executive or Bid Manager", "bid-dashboard", ["bids"]],
  ["learn", "Learn from the numbers", "Conversion, turnaround, revenue and performance, by person, team, client and period.", ["Open the bids behind every figure", "Export as Excel, CSV or PDF"], "chart", "Bid Manager and Super Admin", "analytics", ["bi"]],
] as const).map(([k, title, text, points, icon, who, image, needs]) => e("STEP", `step-${k}`, { title, text, points: [...points], icon, who, image: shot(image), needs: [...needs] }));

/** The workspaces as the application has them: Super Admin, Admin (Bid Manager), Member (Bid Executive), and the two portals. */
const WORKSPACES: Built[] = ([
  ["super", "Super Workspace", "team", "Super Admin", "The whole organisation on one page: every team, every bid and what they are worth.", "All teams, bids, clients, vendors and figures", "People and rights, rules, lists and the plan", "super-home", "access", "Roles and rights", ["dashboard"]],
  ["manager", "Bid Manager Workspace", "team", "Bid Manager", "The day of a team: what came in, who works on it, what is due and what waits for approval.", "The bids of the team by stage, and everybody's workload", "Who takes a bid, and whether a quotation may go out", "manager-home", "approvals", "Approvals", ["dashboard"]],
  ["executive", "Bid Executive Workspace", "team", "Bid Executive", "Today first: own bids, own deadlines and the next client to call.", "Own and shared bids, and new ones nobody has taken", "Specification, price and follow-up, within the rights given", "exec-home", "follow-ups", "Follow-ups", ["dashboard"]],
  ["client", "Client Workspace", "outside", "Your clients, by invitation", "Clients sign in to send a request, read the quotation you released and answer it. Cost, margin and vendor names never appear there.", "", "", "", "", "", ["client_workspaces"]],
  ["vendor", "Vendor Workspace", "outside", "Your vendors, by invitation", "Vendors answer price requests, send quotations and confirm awards. They see neither your client's name nor the prices of other vendors.", "", "", "", "", "", ["vendor_workspaces"]],
] as const).map(([k, title, type, who, text, sees, decides, image, second, secondName, needs]) => e("WORKSPACE", `workspace-${k}`, { title, type, who, text, sees, decides, image: image && shot(image), second: second && shot(second), secondName, needs: [...needs] }));

const SOLUTIONS: Built[] = [
  ...INDUSTRIES.map((i) => e("SOLUTION", `solution-${i.key}`, { title: i.title, text: i.text, type: "industry", points: i.points, icon: i.icon, image: i.image, groups: i.groups, ...pageOf(i), needs: ["bids"] })),
  ...([
    ["managers", "Bid Managers", "Know at nine in the morning what is due today, who works on it and what waits for your approval.", ["Assignment with the workload in view", "One approval centre", "Turnaround report"], "gauge", "manager-home", ["approvals"]],
    ["executives", "Bid Executives", "Your bids, your deadlines and your next step, without searching.", ["Personal task list", "Five steps from request to sent quotation", "Drafts that save themselves"], "check-circle", "exec-home", ["rfqs"]],
    ["leaders", "Business leaders", "See what is quoted, won, invoiced and collected, and who makes it happen.", ["Executive overview", "Revenue per client and person", "Reports on a schedule"], "trending-up", "super-home", ["bi"]],
    ["groups", "Groups with several companies", "Each company has its own workspace, people, plan and look, separate from the others.", ["Separate data for every organisation", "Own Super Admin and rules", "One place to log in"], "building", "people", ["company_setup"]],
  ] as const).map(([k, title, text, points, icon, image, needs]) => e("SOLUTION", `solution-${k}`, { title, text, type: "role", slug: "", points: [...points], icon, image: shot(image), needs: [...needs] })),
];

const screen = (k: string, title: string, text: string, points: string[], who: string, needs: string[], tone: string, home = false, dark = false) => e("SCREEN", `screen-${k}`, { title, text, points, who, image: shot(k), dark: dark ? shot(`${k}-dark`) : "", tone, home, needs });
const SCREENS: Built[] = [
  screen("super-home", "Main dashboard", "The start page of a Super Admin: bids, value, people and what needs a decision across the whole organisation.", ["The whole organisation on one page", "Open the records behind a number", "Can be arranged by each person"], "Super Admin", ["dashboard"], "slate", true),
  screen("bid-dashboard", "Bid Dashboard", "All bids in one picture: received, under review, submitted, won, lost and still open.", ["Compare with the period before", "Quick ways to the most common tasks", "Open the bids behind each number"], "Super Admin and Bid Manager", ["bid_dashboard"], "ember", true, true),
  screen("manager-home", "Bid Manager workspace", "The start page of an Admin: bids by stage, approvals, team and deadlines.", ["Bids by stage", "What waits for approval", "Workload of the team"], "Bid Manager", ["dashboard"], "sky", true),
  screen("exec-home", "Bid Executive workspace", "The start page of a Member: own bids, own week, own deadlines.", ["Today first", "Own results", "Can be arranged by each person"], "Bid Executive", ["dashboard"], "sage", true),
  screen("rfq", "RFQ management", "Requests that have no quotation yet, with owner, deadline and possible duplicates.", ["From e-mail, file or import", "Unassigned requests stand out", "Turnaround clock per request"], "Bid Manager and Bid Executive", ["rfqs"], "sand", true),
  screen("bid-detail", "One bid", "Status, deadline, countries, price and the next step of a single bid.", ["The next step is always on top", "Details, pricing, quotation, submission and discussion as tabs", "Everybody sees who is editing"], "Everyone who works on the bid", ["bids"], "rose", true),
  screen("bid-pricing", "Pricing", "Costs, prices, fees, tax and totals of a quotation.", ["Price per country or service", "Margin only for people who may see it", "Tax and advance payment"], "Bid Executive and Bid Manager", ["bids"], "ember", true),
  screen("quotations", "Quotations", "Every quotation with its version, value and where it stands with the client.", ["Versions with number and document", "Approval and validity in view"], "Bid Executive and Bid Manager", ["bids"], "slate"),
  screen("bid-pdf", "Quotation document", "The finished quotation before it goes out, in the design you choose.", ["Eleven designs", "PDF and Word", "Your logo and the client's"], "Bid Executive and Bid Manager", ["pdf_documents"], "sand", true),
  screen("clients", "Client management", "Every client with class, contact, number of bids and value.", ["Cards or list", "Import and export", "Contacts for each bid"], "Everyone with access to clients", ["clients"], "sky", true),
  screen("client-360", "One client", "Contacts, owner, terms and all earlier bids of a client.", ["History of quotes and results", "Terms and documents", "Who looks after them"], "Everyone with access to clients", ["clients"], "sage"),
  screen("vendor-dashboard", "Vendor Dashboard", "Vendors, open requests, answers and orders.", ["Who still has to answer", "Preferred vendors", "Response time and quality"], "Bid Manager and vendor team", ["vendor_dashboard"], "sage", true),
  screen("quotation-compare", "Vendor quotations compared", "Answers of several vendors side by side, with your margin for each.", ["Score with its reasons", "Negotiation and versions", "You decide"], "Bid Manager and vendor team", ["vendors"], "sky"),
  screen("follow-ups", "Client follow-ups", "Planned contacts with clients after a quotation went out.", ["Overdue and due today first", "Ready-made texts", "Linked to the bid"], "Bid Executive and Bid Manager", ["follow_up_tasks"], "rose", true),
  screen("work-status", "Employee work status", "Who works on what, and what was finished today.", ["Counted from records", "Targets, leave and reports", "Members see only themselves"], "Bid Manager and Super Admin", ["work_status"], "sand"),
  screen("workload", "Workload", "Open work per person, weighed by priority and deadline.", ["Who has room", "Suggestions with their reasons"], "Bid Manager", ["workload"], "sky"),
  screen("performance", "Performance", "Results of bids and people over a month, quarter or year.", ["Targets beside results", "Weights you set"], "Super Admin and Bid Manager", ["rp"], "slate", true),
  screen("leaderboard", "Performance leaderboard", "Results per person for a month, quarter or year.", ["Weights you set", "Amounts of others stay hidden from Members"], "Everyone, with their own rights", ["rp"], "ember"),
  screen("analytics", "Reports and analytics", "The executive overview with trends and what stands out.", ["Eleven pages of analysis", "Saved views", "Export"], "Super Admin and Bid Manager", ["bi_overview"], "night", true, true),
  screen("master-data", "Master Data", "The lists behind every form: industries, services, methods, places, reasons and more.", ["Filled from the start", "Own entries and import", "History of every change"], "Super Admin", ["master_data"], "sand", true),
  screen("access", "Users and access", "Who may do what, for one person or for many at once.", ["Ready-made templates", "Summary before saving", "Full history"], "Super Admin", ["users"], "slate"),
  screen("studio", "Design Studio", "Themes, e-mail designs and documents of your organisation.", ["Try a theme before others see it", "Festival looks", "Versions"], "Super Admin", ["design_studio"], "rose"),
  screen("console", "Console Admin", "Where the SampBidx team looks after organisations, plans, features and this website.", ["Organisations and subscriptions", "Features per plan and company", "No view into bids or prices of a client"], "SampBidx team", [], "night"),
];

const samp = (k: string, title: string, text: string, href: string) => e("APP", `app-${k}`, { title, app: k, text, href });
/** Only addresses that were opened and seen to be the official ones. SampCode has none yet: it gets one in the Console. */
const APPS: Built[] = [
  samp("sampforce", "SampForce", "Sales CRM. Requests and clients from sales arrive in SampBidx as new bids to prepare.", "https://sampforce.sampledge.com"),
  samp("sampconnect", "SampConnect", "Secure team chat and calls, also opened from inside SampBidx, next to the bid you work on.", "https://connect.sampledge.com"),
  samp("sampcrew", "SampCrew", "The people side of a company: HR for your team.", "https://sampcrew.sampledge.com"),
  samp("sampcode", "SampCode", "Market research platform: survey programming, fieldwork, data quality and analysis in one workspace.", ""),
  samp("samptrek", "SampTrek", "Project management. Won bids move on here, and their progress comes back to SampBidx.", "https://samptrek.sampledge.com"),
  samp("sampbidx", "SampBidx", "Bids and quotations, from the first request to the result. You are here.", "https://sampbidx.sampledge.com"),
];

const frame = (image: string, title: string, text: string, x: number | null = null, y: number | null = null) => ({ image: shot(image), title, text, x, y });
const demo = (k: string, title: string, text: string, image: string, frames: ReturnType<typeof frame>[], needs: string[], home = false) => e("DEMO", `demo-${k}`, { title, text, video: "", image: shot(image), frames, home, needs });
const DEMOS: Built[] = [
  demo("overview", "SampBidx in one minute", "The whole way of a bid, on six screens.", "bid-dashboard", [frame("bid-dashboard", "Start with the picture", "The Bid Dashboard shows what came in, what is open and what was won."), frame("new-bid", "A request becomes a bid", "Five short steps. Nothing goes to the client before you have seen the document."), frame("bid-pricing", "Price it", "Costs, fees and tax in one table."), frame("bid-pdf", "Check the document", "Choose a design. Your logo and terms are already there."), frame("follow-ups", "Stay in touch", "Planned contacts remind you before they are due."), frame("analytics", "Learn from it", "The executive overview shows what stands out.")], ["bids"], true),
  demo("create", "Create a bid", "From the client's e-mail to a priced bid.", "new-bid", [frame("new-bid", "Open Add new bid", "The bid number is already on the page. Paste the client's e-mail to fill in what it says.", 60, 35), frame("bid-countries", "Add the countries", "One row per country with sample, length and audience.", 60, 60), frame("bid-pricing", "Set the price", "Take it from your rate card or type it in.", 60, 60), frame("bid-detail", "Done", "The bid has its own page with the next step on top.", 60, 45)], ["bids"], true),
  demo("rfq", "Process an RFQ", "What happens with a request before there is a quotation.", "rfq", [frame("rfq", "New requests wait in one list", "RFQ management shows every request that has no quotation yet.", 60, 50), frame("workload", "Find somebody with room", "Workload counts open bids, priority and deadlines.", 60, 45), frame("bid-detail", "The owner takes over", "Requirements, files and discussion are on the bid.", 60, 70)], ["rfqs"]),
  demo("quotation", "Prepare and approve a quotation", "Price, document, approval, sending.", "bid-pdf", [frame("bid-pricing", "Price per country", "Fees, tax and totals are worked out for you.", 60, 60), frame("bid-pdf", "Look at the document", "This is exactly what the client gets.", 60, 60), frame("approvals", "Approval", "The manager approves it or returns it with a comment.", 60, 45), frame("submissions", "Sent and recorded", "Submissions shows which version went out, when and how.", 60, 55)], ["bids", "approvals"], true),
  demo("navigation", "Find your way around", "Menu, search and start page.", "manager-home", [frame("manager-home", "Your start page", "It shows what your role needs and can be rearranged."), frame("bids", "The menu on the left", "Every section with its pages, always in view. Drag to change the order.", 10, 50), frame("bids", "Search or jump to", "Press Ctrl K (Command K on a Mac) and type the name of a page.", 72, 4)], ["dashboard"]),
  demo("team", "Lead a team", "People, access and workload.", "people", [frame("people", "People", "Add somebody and choose a role. They set their own password from the invitation.", 60, 45), frame("access", "Access", "Start with a template and adjust single rights.", 60, 50), frame("workload", "Workload", "See who has room before you assign the next bid.", 60, 50), frame("work-status", "Work status", "Finished work of the day, counted from the records.", 60, 50)], ["users"]),
  demo("analytics", "Read the numbers", "From the overview to the single bid.", "analytics", [frame("analytics", "Executive overview", "Key figures and what stands out.", 60, 30), frame("bid-dashboard", "Bid Dashboard", "Choose a period and open the bids behind a number.", 60, 60), frame("leaderboard", "Leaderboard", "Results per person with weights you set.", 60, 50)], ["bi"]),
];

const COMPARE: Built[] = ([
  ["requests", "New requests", "Spread over mailboxes", "One list with owner and deadline"], ["deadlines", "Deadlines", "A note in a calendar", "A clock per bid with reminders"], ["versions", "Quotation versions", "final_v3_new.xlsx", "Numbered versions with their document"], ["approval", "Approval", "\"Looks good\" in a chat", "A recorded decision before sending"],
  ["followup", "Follow-ups", "When somebody remembers", "Planned, with a reminder"], ["costs", "Costs and margins", "Visible to everyone with the file", "Visible to people with the right"], ["results", "Results", "Counted by hand at month end", "Live, with the bids behind each number"],
] as const).map(([k, title, before, after]) => e("COMPARE", `compare-${k}`, { title, before, after, needs: [] }));

const UPDATES: Built[] = [
  e("UPDATE", "update-website", { title: "A website and a Help Centre for SampBidx", date: "2026-12-26", tag: "New", text: "SampBidx has a public home now. You can look at the product, read step-by-step guides and send us a question without an account.\n\nPeople with an account log in from the top right corner. Your workspace, address and password stay the same.", image: "", needs: [] }),
  e("UPDATE", "update-company", { title: "Company Setup", date: "2026-12-26", tag: "New", text: "Profile, offices, regional settings, plan, usage and invoices of a company now have one place, with a guided setup in eight steps.", image: "", needs: ["company_setup"] }),
  e("UPDATE", "update-contacts", { title: "Several contacts per client", date: "2026-12-26", tag: "New", text: "Keep all contact persons of a client and choose for each bid who gets the quotation in To, CC or BCC.", image: "", needs: ["client_contacts"] }),
  e("UPDATE", "update-work", { title: "Employee work status", date: "2026-12-26", tag: "New", text: "Managers see finished bids, costings and follow-ups of their team. The figures come from the records. Keys, clicks and mouse movements are not recorded.", image: "", needs: ["work_status"] }),
];

const link = (k: string, place: string, title: string, href: string, icon = "", text = "") => e("LINK", `link-${k}`, { title, href, place, icon, text });
const LINKS: Built[] = [
  link("m-about", "menu", "About", "/about"), link("m-features", "menu", "Features", "/features"), link("m-solutions", "menu", "Solutions", "/solutions"), link("m-usps", "menu", "Our USPs", "/#usps"), link("m-showcase", "menu", "Showcase", "/#showcase"), link("m-family", "menu", "Ecosystem", "/#family"), link("m-pricing", "menu", "Pricing", "/pricing"), link("m-contact", "menu", "Contact", "/contact"),
  link("h-help", "resources", "Help Centre", "/help", "globe", "Search guides and answers"), link("h-kb", "resources", "Knowledge base", "/knowledge-base", "layers", "Step-by-step articles"), link("h-faq", "resources", "FAQs", "/faq", "file-text", "Short answers to common questions"), link("h-how", "resources", "How it works", "/how-it-works", "shuffle", "One bid, step by step"), link("h-tour", "resources", "Product tour", "/product-tour", "gauge", "Real screens and guided demos"), link("h-ask", "resources", "Technical support", "/contact?topic=support", "mail", "Send a question to our team"),
  link("p-about", "product", "About SampBidx", "/about"), link("p-workspaces", "product", "Workspaces", "/#workspaces"), link("p-how", "product", "How it works", "/how-it-works"), link("p-tour", "product", "Product tour", "/product-tour"), link("p-pricing", "product", "Plans and pricing", "/pricing"), link("p-demo", "product", "Book a demo", DEMO), link("p-signup", "product", "Create free account", "/signup"),
  ...(["bids", "quotes", "clients", "vendors", "team", "insight", "contact", "setup"] as const).map((k) => link(`x-${k}`, "features", GROUPS.find((g) => g.key === `group-${k}`)!.data.title as string, `/features/${GROUP_PAGES[k].slug}`)),
  ...INDUSTRIES.map((i) => link(`i-${i.key}`, "industries", i.title, `/solutions/${i.slug}`)),
  link("s-help", "support", "Help Centre", "/help"), link("s-kb", "support", "Knowledge base", "/knowledge-base"), link("s-faq", "support", "FAQs", "/faq"), link("s-updates", "support", "Product updates", "/updates"), link("s-contact", "support", "Contact", "/contact"),
];

const PAGES: Built[] = [
  e("PAGE", "page-about", { title: "About SampBidx", slug: "about", summary: "Why SampBidx exists, who it is for and how we build it.", updated: "2027-01-02", footer: false, seoTitle: "About SampBidx, the digital bidding workspace", seoText: "SampBidx is a digital bidding workspace by Sampledge. Read what it does, which teams it is made for and the rules we follow when we build it.", focus: ["digital bidding workspace", "about SampBidx", "Sampledge"], canonical: "", social: "", hide: false, body: ABOUT }),
  e("PAGE", "page-security", { title: "Security", slug: "security", summary: "Who sees what is decided on the server, for every person, every client and every vendor.", updated: "2027-01-02", footer: true, seoTitle: "Security and access rights in SampBidx", seoText: "How SampBidx protects bid data: rights checked on the server, separate data per organisation, two-step sign-in, an audit log that cannot be changed and encrypted backups.", focus: ["bid management security", "access rights for quotations", "audit log"], canonical: "", social: "", hide: false, body: SECURITY }),
  e("PAGE", "page-privacy", { title: "Privacy policy", slug: "privacy-policy", summary: "What this website and SampBidx store, why, and how to have it changed or deleted.", updated: "2027-01-02", footer: true, body: `### What this page covers
This page describes the public website of SampBidx and the account you create here. What an organisation stores about its own clients, vendors and bids inside its workspace is decided by that organisation. Ask the organisation about that data.

### When you only visit the website
You can read every public page without an account. We do not use advertising cookies.

Your browser remembers the theme you choose, your answer to the cookie notice and the page on which your visit began. This stays on your device. Only when you send us a form does it tell us the page where your visit began and the website you came from.

### Counting visits
If we count visits, we use Google Analytics, and a notice asks you first. Nothing is loaded and no cookie is set for this before you agree. If you say no, or if there is no notice, your visit is not counted. You can change your answer at any time with the link "Cookie settings" at the end of each page.

When you rate an article, we store the rating with a scrambled value made from your network address and browser, so that one visitor counts once. The address itself is not stored with the rating.

### When you send us a question
We store your name, e-mail address, subject, message and files, and your company and phone number if you give them. For a demo we also store your country, industry and the day and time you would like. We use all of this to answer you. The message is also sent by e-mail to our support team.

### When you create an account
We store what you enter in the form, a scrambled form of your password that cannot be read back, and the times and network addresses of sign-ins. We need these to run your account and to protect it.

One cookie keeps you signed in. It is removed when you log out.

### Videos
Some pages can show videos from YouTube or Vimeo. They load only after you press play. From then on the rules of that service apply.

### Who sees the data
The SampBidx team, as far as their work needs it. We do not sell personal data.

### Your choices
You can ask what we store about you, and have it corrected or deleted. Write to us through the [contact page](/contact?topic=support). We may ask you to confirm that the e-mail address is yours.

### Changes
When this page changes, the date at the top changes with it.` }),
  e("PAGE", "page-terms", { title: "Terms and conditions", slug: "terms", summary: "The rules for using this website and an account that you open here.", updated: "2026-12-26", footer: true, body: `### What these terms cover
These terms apply to this website and to accounts opened through it. A signed agreement between your organisation and the SampBidx team comes first where it says something different.

### Your account
Give correct details when you create an account and keep them up to date. Keep your password to yourself. Your organisation is responsible for what the people it invites do in its workspace.

### Free accounts and trials
The sign-up page shows which plan a new account starts with, how many people can use it and whether it has a trial. When a trial ends, the rules on the [pricing page](/pricing) apply.

### Paid plans
Price, period and limits of a paid plan are agreed with the SampBidx team before it starts. There is no automatic charge on this website.

### Fair use
Do not try to reach data of others, disturb the service, send unwanted mail through it or upload harmful or unlawful content. We may suspend an account that does.

### Your content
What you enter belongs to you or your organisation. We process it to provide the service.

### Pictures on this website
The screens show the real application with an invented company. Names and figures in them are examples.

### Availability
We work to keep SampBidx available and correct, and plan maintenance with care. We cannot promise that it is never interrupted.

### Ending
You can stop using SampBidx at any time. To close an organisation or have its data deleted, write to us through the [contact page](/contact?topic=support).

### Changes
When these terms change, the date at the top changes with them.` }),
];

export const PAGE_CONTENT: Built[] = [...SECTIONS, ...GROUPS, ...FEATURES, ...USPS, ...STEPS, ...WORKSPACES, ...SOLUTIONS, ...SCREENS, ...APPS, ...DEMOS, ...COMPARE, ...UPDATES, ...LINKS, ...PAGES];

/** Keys of the first design. They move to the archive once, when the second design arrives on a website that already runs. */
export const RETIRED = /^(home-(hero|strip|showcase|problems|workflow|features|demos|compare|family|solutions|pricing|faq|closing)|why-(lifecycle|deadline|owner|version|fair|industry|access|scale)|solution-services|link-(features|solutions|how|tour|pricing|contact|r-help|r-kb|r-faq|r-tut|r-up|f-\w+))$/;

/** What each group of settings holds until the Console changes it. */
export const SITE_DEFAULTS: Record<string, SiteData> = {
  look: { theme: "white", themes: ["white", "midnight", "royal", "lavender", "emerald", "neutral", "graphite"], mode: "light", mayChoose: true, accent: "", motion: "full", font: "modern" },
  brand: { name: "SampBidx", tagline: "One structured digital workspace for bids, clients, vendors, prices and the teams behind them.", logoLight: "", logoDark: "" },
  buttons: { login: "Login", signup: "Create Free Account", showSignup: true },
  support: { email: "", salesEmail: "", chat: true, welcome: "Hello! What would you like to know about SampBidx? Choose a topic or type a question.", note: "Automatic answers from our Help Centre, not a live person", answerTime: "" },
  film: { video: "/site/film/sampbidx-film.mp4", small: "/site/film/sampbidx-film-small.mp4", image: "/site/film/poster.webp", name: "Every Opportunity Deserves a Smarter Bid", length: 41, story: "Requests arrive from everywhere: e-mails, spreadsheets, phone calls and client portals, each with a deadline. They circle in the dark, find their place in a wall of tiles, and the tiles turn over into the Bid Dashboard of SampBidx. The tiles turn again to show vendor prices side by side, the approval of a quotation and the results of a team, and then the workspaces of a Super Admin, a Bid Manager and a Bid Executive next to each other. The film ends with the logo and the words: Smarter Bidding. Stronger Business Decisions." },
  connect: { on: true, href: "https://connect.sampledge.com", title: "Chat with your team on SampConnect", text: "SampConnect is the team chat of the Samp family. If you already have an account, open it here. Your SampBidx account stays as it is, and no new one is created." },
  tracking: { google: "", bing: "", ga: "", gtm: "", notice: "May we count your visit? It helps us see which pages are useful. We use Google Analytics only if you agree, and no advertising cookies." },
  forms: { support: true, demo: true, sales: true, files: true, company: true, phone: true, thanks: "Thank you. Your message has reached us and we will answer by e-mail." },
  pricing: { showFree: true, plans: [], highlight: "", prices: true, title: "Plans that follow your team", text: "Every plan has one number of people, shared by Super Admins, Admins and Members in any mix.", note: "There is no automatic charge on this website. Paid plans are agreed with the SampBidx team, who write the invoice." },
  seo: {
    index: true, image: "/site/share.png",
    homeTitle: "SampBidx: bid and quotation management software", homeText: "Bid and quotation management software for RFQs, prices, clients, vendors and bidding teams. Follow every opportunity in one structured workspace.", homeFocus: ["bid and quotation management software", "bidding software", "bid management platform"],
    featuresTitle: "Features for bids, quotations and vendors", featuresText: "All SampBidx features by subject: bids and RFQs, quotations and pricing, clients, vendors, team workload, analytics, follow-ups and permissions.", featuresFocus: ["bidding software features"],
    solutionsTitle: "Bidding solutions by industry and role", solutionsText: "Bidding solutions for market research, digital marketing, IT, finance and SaaS, and for Bid Managers, Bid Executives and business leaders.", solutionsFocus: ["bidding solutions"],
    howTitle: "The bid management process in eleven steps", howText: "See the bid management process step by step: request, specification, assignment, quotation, approval, submission, follow-up and result.", howFocus: ["bid management process", "RFQ process"],
    tourTitle: "Product tour: real screens of SampBidx", tourText: "Take a product tour of the real SampBidx screens: dashboards, bids, pricing, clients, vendors and reports, with short guided demos.", tourFocus: ["SampBidx product tour"],
    pricingTitle: "SampBidx plans and pricing", pricingText: "Compare SampBidx pricing and plans by people, storage and features. Create a free account or talk to us about the plan that fits your team.", pricingFocus: ["SampBidx pricing"],
    faqTitle: "Questions and answers about SampBidx", faqText: "Questions about SampBidx answered in short: accounts, bids, quotations, clients, vendors, teams, workspaces and subscriptions.", faqFocus: ["SampBidx questions"],
    helpTitle: "SampBidx Help Centre", helpText: "Search the SampBidx Help Centre for guides and answers, from the first sign-in to permissions and reports, or send our team a question.", helpFocus: ["SampBidx help"],
    knowledgeTitle: "Bid management guides and knowledge base", knowledgeText: "Bid management guides: what an RFQ is, how to raise your win rate, and step-by-step articles for bids, quotations, teams and administration.", knowledgeFocus: ["bid management guides"],
    updatesTitle: "SampBidx product updates", updatesText: "Product updates for SampBidx: new features and improvements for bids, quotations, clients, vendors and teams, newest first.", updatesFocus: ["SampBidx updates"],
    contactTitle: "Contact the SampBidx team", contactText: "Contact SampBidx with a question about the product, technical support or a plan for your organisation. A person reads every message.", contactFocus: ["contact SampBidx"],
    demoTitle: "Book a free demo of SampBidx", demoText: "Book a demo of SampBidx and bring one of your own requests. Choose the day and time that suit you, and our team confirms by e-mail.", demoFocus: ["SampBidx demo", "bid management software demo"],
    ...Object.fromEntries(["home", "features", "solutions", "how", "tour", "pricing", "faq", "help", "knowledge", "updates", "contact", "demo"].map((k) => [`${k}Hide`, false])),
  },
  contact: { company: "", email: "", phone: "", address: "", hours: "" },
  social: { linkedin: "", youtube: "", facebook: "", instagram: "", x: "" },
  pages: { on: true, features: true, solutions: true, how: true, tour: true, pricing: true, faq: true, help: true, knowledge: true, updates: true, contact: true, demo: true },
};
