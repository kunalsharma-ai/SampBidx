import type { SiteData } from "@sampbidx/core";

/** One entry that ships with SampBidx. The Console can change every one of them; only untouched ones follow this file. */
export interface Built { kind: string; key: string; data: SiteData }
export const e = (kind: string, key: string, data: SiteData): Built => ({ kind, key, data });
const shot = (n: string) => `/site/screens/${n}.webp`;
const art = (n: string) => `/art/${n}.webp`;
const btn = (label: string, href: string, look: "main" | "soft" | "plain" = "soft") => ({ label, href, look });
const pt = (title: string, text = "") => ({ title, text });

const SECTIONS: Built[] = [
  e("SECTION", "home-hero", { layout: "hero", eyebrow: "Bid and quotation management", title: "Every Bid. Every Opportunity. One Intelligent Workspace.", text: "Manage RFQs, streamline bidding operations, coordinate teams, prepare quotations and track every opportunity from one centralised platform. SampBidx brings your entire bidding workflow together.", buttons: [btn("Create account", "/signup", "main"), btn("Login", "/login"), btn("Explore features", "/features"), btn("Watch product demo", "/product-tour#demos", "plain")], image: "" }),
  e("SECTION", "home-strip", { layout: "strip", title: "What is inside", points: [pt("One record per bid", "from the client's request to the result"), pt("11 quotation designs", "as PDF or Word"), pt("6 languages", "including right-to-left Arabic"), pt("248 countries", "ready for multi-country bids")] }),
  e("SECTION", "home-showcase", { layout: "showcase", eyebrow: "The product", title: "See the work, not a drawing of it", text: "These are screens of the application itself, filled with an invented company. Choose one and look around.", buttons: [btn("Take the full tour", "/product-tour")] }),
  e("SECTION", "home-problems", { layout: "problems", eyebrow: "Why SampBidx", title: "The problems it takes off your desk", text: "Bids rarely fail on price alone. They fail because a request sat in a mailbox, a version went missing or nobody followed up." }),
  e("SECTION", "home-workflow", { layout: "workflow", eyebrow: "How it works", title: "Follow one bid from request to result", text: "Eleven steps, one record. Choose a step to see what happens there.", buttons: [btn("See every step", "/how-it-works")] }),
  e("SECTION", "home-features", { layout: "features", eyebrow: "Features", title: "Everything a bidding team does in a day", text: "Only features that are live today are listed here.", buttons: [btn("All features", "/features")] }),
  e("SECTION", "home-demos", { layout: "demos", eyebrow: "Demos", title: "Watch it work", text: "Short guided demos made from the real screens. Play, pause or step through at your own speed.", buttons: [btn("All demos", "/product-tour#demos")] }),
  e("SECTION", "home-compare", { layout: "compare", eyebrow: "Before and after", title: "What changes on the first day" }),
  e("SECTION", "home-family", { layout: "family", eyebrow: "The Samp family", title: "Connected where the work continues", text: "SampBidx works on its own. When your company also uses the other Samp applications, requests come in and won bids move on without typing them again.", points: [pt("SampForce", "Requests and clients from sales arrive in SampBidx as new bids to prepare."), pt("SampTrek", "Won bids move on to project management, and their progress comes back to your PM Dashboard."), pt("SampConnect", "The chat of your team, opened from inside SampBidx and next to the bid you are working on.")] }),
  e("SECTION", "home-solutions", { layout: "solutions", eyebrow: "Solutions", title: "Built for teams that live on quotations", buttons: [btn("Find your team", "/solutions")] }),
  e("SECTION", "home-pricing", { layout: "pricing", eyebrow: "Plans", title: "Start small, grow when you win", buttons: [btn("Compare plans", "/pricing")] }),
  e("SECTION", "home-faq", { layout: "faq", eyebrow: "Questions", title: "Good to know before you start", buttons: [btn("All questions", "/faq"), btn("Open the Help Centre", "/help", "plain")] }),
  e("SECTION", "home-closing", { layout: "closing", title: "Your next request is already on its way", text: "Give it a home. Create an account, or let us show you SampBidx with your own way of working in mind.", buttons: [btn("Create account", "/signup", "main"), btn("Request a demo", "/contact?topic=demo")], image: art("prop-trophy") }),
];

const GROUPS: Built[] = ([
  ["bids", "Bid and RFQ management", "Every request gets a number, an owner and a deadline, and keeps its whole history in one place.", "file-text", "prop-bids", "bid-detail"],
  ["quotes", "Quotations and pricing", "From cost to a designed quotation, with approval before anything reaches the client.", "tag", "prop-plans", "bid-pricing"],
  ["clients", "Clients", "One list of clients with contacts, owners, history and value.", "building", "prop-clients", "clients"],
  ["vendors", "Vendors and procurement", "Ask, compare, negotiate and order from the vendors that fit.", "truck", "prop-vendors", "vendor-dashboard"],
  ["team", "Team and workload", "Everybody knows what is theirs, and managers see where help is needed.", "users", "prop-team", "work-status"],
  ["insight", "Analytics and performance", "Numbers that come from the records themselves, with the bids behind every figure.", "chart", "prop-analytics", "analytics"],
  ["contact", "E-mail, follow-ups and notifications", "Send, plan and remember every contact with a client.", "mail", "prop-mail", "follow-ups"],
  ["setup", "Settings, access and design", "Your lists, your rules, your look. Changed on the screen, not in code.", "settings", "prop-settings", "access"],
] as const).map(([k, title, text, icon, image, screen]) => e("FEATURE_GROUP", `group-${k}`, { title, text, icon, image: art(image), screen: `screen-${screen}` }));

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

const USPS: Built[] = ([
  ["lifecycle", "The whole life of a bid in one place", "The request is in a mailbox, the price in a spreadsheet, the quotation in a folder and the result in somebody's head.", "One record carries the bid from the first request to the final result, with every version, file and decision on it.", "layers", "prop-bids", ["bids"]],
  ["deadline", "Deadlines that speak up", "A request arrives on Friday evening. On Tuesday somebody asks what happened to it.", "The turnaround clock starts with the request, counts your working hours and warns the owner and the manager in time.", "calendar-check", "prop-time", ["tat"]],
  ["owner", "Every bid has a name on it", "Everybody thought somebody else was working on it.", "Each bid has an owner, a team and a visible history. Unassigned bids and overloaded people stand out.", "users", "prop-team", ["rfq_assignment"]],
  ["version", "The client and you talk about the same version", "The client accepts a price that you changed two versions ago.", "Every quotation version keeps its number, price and document. Only approved versions can be sent.", "history", "prop-plans", ["bids"]],
  ["fair", "Performance without guesswork", "Who is busy and who is good? The loudest voice wins.", "Figures come from finished work in the records. SampBidx does not record keys, clicks or mouse movements.", "gauge", "prop-trophy", ["work_status"]],
  ["industry", "One system for every line of business", "Each department keeps its own tool because the standard form never fits.", "Forms, units, prices and terms follow the service and the industry, and your own entries extend them.", "globe", "prop-settings", ["master_data"]],
  ["access", "People see what they should, and nothing more", "The cost sheet went to everybody because the folder was shared.", "Costs, margins and prices have rights of their own. What a person may not see never leaves the server.", "lock", "prop-security", ["users"]],
  ["scale", "Ready for more than one company", "A new branch means a new copy of everything.", "Each organisation works in its own separate workspace with its own people, plan, look and rules.", "building", "prop-database", ["company_setup"]],
] as const).map(([k, title, problem, text, icon, image, needs]) => e("USP", `why-${k}`, { title, problem, text, icon, image: art(image), needs: [...needs] }));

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

const SOLUTIONS: Built[] = ([
  ["research", "Market research and sample companies", "Quote surveys, groups, interviews and sample in many countries, with incidence, length and feasibility where they belong.", ["Forms per method, from online surveys to focus groups", "Rate cards by length and incidence", "Vendor requests per country"], "globe", "hero-admin", ["bids"]],
  ["services", "Agencies and service companies", "Answer more requests with the same team, and send quotations that look like your brand.", ["Own services, units and terms", "Quotation designs as PDF and Word", "Follow-ups that do not depend on memory"], "briefcase", "hero-member", ["bids"]],
  ["managers", "Bid Managers", "Know at nine in the morning what is due today, who works on it and what waits for your approval.", ["Assignment with the workload in view", "One approval centre", "Turnaround report"], "gauge", "prop-time", ["approvals"]],
  ["executives", "Bid Executives", "Your bids, your deadlines and your next step, without searching.", ["Personal task list", "Five steps from request to sent quotation", "Drafts that save themselves"], "check-circle", "prop-bids", ["rfqs"]],
  ["leaders", "Business leaders", "See what is quoted, won, invoiced and collected, and who makes it happen.", ["Executive overview", "Revenue per client and person", "Reports on a schedule"], "trending-up", "prop-analytics", ["bi"]],
  ["groups", "Groups with several companies", "Each company has its own workspace, people, plan and look, separate from the others.", ["Separate data for every organisation", "Own Super Admin and rules", "One place to log in"], "building", "hero-super", ["company_setup"]],
] as const).map(([k, title, text, points, icon, image, needs]) => e("SOLUTION", `solution-${k}`, { title, text, points: [...points], icon, image: art(image), needs: [...needs] }));

const screen = (k: string, title: string, text: string, points: string[], who: string, needs: string[], home = false, dark = false) => e("SCREEN", `screen-${k}`, { title, text, points, who, image: shot(k), dark: dark ? shot(`${k}-dark`) : "", home, needs });
const SCREENS: Built[] = [
  screen("bid-dashboard", "Bid Dashboard", "All bids in one picture: received, under review, submitted, won, lost and still open.", ["Compare with the period before", "Quick ways to the most common tasks", "Open the bids behind each number"], "Super Admin and Bid Manager", ["bid_dashboard"], true, true),
  screen("bid-detail", "One bid", "Status, deadline, countries, price and the next step of a single bid.", ["The next step is always on top", "Details, countries, pricing, quotation, submission and discussion as tabs", "Everybody sees who is editing"], "Everyone who works on the bid", ["bids"], true),
  screen("bid-pricing", "Pricing", "Costs, prices, fees, tax and totals of a quotation.", ["Price per country", "Margin only for people who may see it", "Tax and advance payment"], "Bid Executive and Bid Manager", ["bids"], true),
  screen("bid-pdf", "Quotation document", "The finished quotation before it goes out, in the design you choose.", ["Eleven designs", "PDF and Word", "Your logo and the client's"], "Bid Executive and Bid Manager", ["pdf_documents"]),
  screen("clients", "Clients", "Every client with class, contact, number of bids and value.", ["Cards or list", "Import and export", "Contacts for each bid"], "Everyone with access to clients", ["clients"], true),
  screen("vendor-dashboard", "Vendor Dashboard", "Vendors, open requests, answers and orders.", ["Who still has to answer", "Preferred vendors", "Response time and quality"], "Bid Manager and vendor team", ["vendor_dashboard"], true),
  screen("manager-home", "Bid Manager workspace", "The start page of an Admin: the belt of bids, approvals, team and deadlines.", ["Bids by stage", "What waits for approval", "Workload of the team"], "Bid Manager", ["dashboard"], true),
  screen("exec-home", "Bid Executive workspace", "The start page of a Member: own bids, own week, own deadlines.", ["Today first", "Own results", "Can be arranged by each person"], "Bid Executive", ["dashboard"], true),
  screen("work-status", "Employee work status", "Who works on what, and what was finished today.", ["Counted from records", "Targets, leave and reports", "Members see only themselves"], "Bid Manager and Super Admin", ["work_status"], true),
  screen("leaderboard", "Performance leaderboard", "Results per person for a month, quarter or year.", ["Weights you set", "Amounts of others stay hidden from Members"], "Everyone, with their own rights", ["rp"]),
  screen("analytics", "Reports and analytics", "The executive overview with trends and what stands out.", ["Eleven pages of analysis", "Saved views", "Export"], "Super Admin and Bid Manager", ["bi_overview"], true, true),
  screen("follow-ups", "Client follow-ups", "Planned contacts with clients after a quotation went out.", ["Overdue and due today first", "Ready-made texts", "Linked to the bid"], "Bid Executive and Bid Manager", ["follow_up_tasks"]),
  screen("access", "Users and access", "Who may do what, for one person or for many at once.", ["Ready-made templates", "Summary before saving", "Full history"], "Super Admin", ["users"]),
  screen("studio", "Design Studio", "Themes, e-mail designs and documents of your organisation.", ["Try a theme before others see it", "Festival looks", "Versions"], "Super Admin", ["design_studio"]),
  screen("console", "Console Admin", "Where the SampBidx team looks after organisations, plans, features and this website.", ["Organisations and subscriptions", "Features per plan and company", "No view into bids or prices of a client"], "SampBidx team", []),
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
  link("features", "menu", "Features", "/features"), link("solutions", "menu", "Solutions", "/solutions"), link("how", "menu", "How it works", "/how-it-works"), link("tour", "menu", "Product tour", "/product-tour"), link("pricing", "menu", "Pricing", "/pricing"), link("contact", "menu", "Contact", "/contact"),
  link("r-help", "resources", "Help Centre", "/help", "globe", "Search guides and answers"), link("r-kb", "resources", "Knowledge base", "/knowledge-base", "layers", "Step-by-step articles"), link("r-faq", "resources", "FAQs", "/faq", "file-text", "Short answers to common questions"), link("r-tut", "resources", "Tutorials", "/product-tour#demos", "gauge", "Guided demos of the real screens"), link("r-up", "resources", "Product updates", "/updates", "bell", "What is new in SampBidx"),
  link("f-features", "product", "Features", "/features"), link("f-solutions", "product", "Solutions", "/solutions"), link("f-how", "product", "How it works", "/how-it-works"), link("f-tour", "product", "Product tour", "/product-tour"), link("f-pricing", "product", "Pricing", "/pricing"),
  link("f-help", "support", "Help Centre", "/help"), link("f-kb", "support", "Knowledge base", "/knowledge-base"), link("f-faq", "support", "FAQs", "/faq"), link("f-contact", "support", "Contact support", "/contact?topic=support"),
  link("f-updates", "company", "Product updates", "/updates"), link("f-demo", "company", "Request a demo", "/contact?topic=demo"), link("f-sales", "company", "Contact sales", "/contact?topic=sales"),
];

const PAGES: Built[] = [
  e("PAGE", "page-privacy", { title: "Privacy policy", slug: "privacy-policy", summary: "What this website and SampBidx store, why, and how to have it changed or deleted.", updated: "2026-12-26", footer: true, body: `### What this page covers
This page describes the public website of SampBidx and the account you create here. What an organisation stores about its own clients, vendors and bids inside its workspace is decided by that organisation. Ask the organisation about that data.

### When you only visit the website
You can read every public page without an account. We do not use advertising cookies and do not load trackers of other companies.

Your browser remembers the colours and mode you choose. This stays on your device.

When you rate an article, we store the rating with a scrambled value made from your network address and browser, so that one visitor counts once. The address itself is not stored with the rating.

### When you send us a question
We store your name, e-mail address, subject, message and files, and your company and phone number if you give them. We use them to answer you. The message is also sent by e-mail to our support team.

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

export const PAGE_CONTENT: Built[] = [...SECTIONS, ...GROUPS, ...FEATURES, ...USPS, ...STEPS, ...SOLUTIONS, ...SCREENS, ...DEMOS, ...COMPARE, ...UPDATES, ...LINKS, ...PAGES];

/** What each group of settings holds until the Console changes it. */
export const SITE_DEFAULTS: Record<string, SiteData> = {
  look: { theme: "royal", themes: ["royal", "navy", "purple", "emerald", "teal", "sunset", "graphite"], mode: "system", mayChoose: true, accent: "", motion: "full", font: "modern" },
  brand: { name: "SampBidx", tagline: "Bid and quotation management for teams that answer requests every day. Part of the Samp family of applications.", logoLight: "", logoDark: "" },
  buttons: { login: "Login", signup: "Create account", showSignup: true },
  support: { email: "", salesEmail: "", chat: true, welcome: "Hello! What would you like to know about SampBidx? Choose a topic or type a question.", note: "Automatic answers from our Help Centre, not a live person", answerTime: "" },
  forms: { support: true, demo: true, sales: true, files: true, company: true, phone: true, thanks: "Thank you. Your message has reached us and we will answer by e-mail." },
  pricing: { showFree: true, plans: [], highlight: "", prices: true, title: "Plans that follow your team", text: "Every plan has one number of people, shared by Super Admins, Admins and Members in any mix.", note: "There is no automatic charge on this website. Paid plans are agreed with the SampBidx team, who write the invoice." },
  seo: {
    index: true, image: "/site/share.png",
    homeTitle: "SampBidx: bid and quotation management software", homeText: "Manage RFQs, bids, quotations, clients, vendors and your bidding team in one workspace, from the first request to the final result.",
    featuresTitle: "Features of SampBidx", featuresText: "Bid and RFQ management, quotations and pricing, clients, vendors, team workload, analytics, follow-ups and permissions.",
    solutionsTitle: "Solutions for bidding teams", solutionsText: "How research companies, agencies, Bid Managers, Bid Executives and business leaders work with SampBidx.",
    howTitle: "How SampBidx works, step by step", howText: "Follow a bid through eleven steps: request, specification, assignment, quotation, approval, submission, follow-up and result.",
    tourTitle: "Product tour with real screens", tourText: "Look at dashboards, bids, pricing, clients, vendors and reports of SampBidx, and play short guided demos.",
    pricingTitle: "Plans and pricing", pricingText: "Compare SampBidx plans: people, storage and features. Create an account or talk to us about the plan that fits.",
    faqTitle: "Frequently asked questions", faqText: "Short answers about accounts, bids, quotations, clients, vendors, teams, workspaces and subscriptions.",
    helpTitle: "Help Centre", helpText: "Search guides and answers about SampBidx, from the first sign-in to permissions and reports.",
    knowledgeTitle: "Knowledge base", knowledgeText: "Step-by-step articles for bids, quotations, teams and administration in SampBidx.",
    updatesTitle: "Product updates", updatesText: "What is new in SampBidx.",
    contactTitle: "Contact us", contactText: "Send the SampBidx team a question, request a demo or talk to sales.",
  },
  contact: { company: "", email: "", phone: "", address: "", hours: "" },
  social: { linkedin: "", youtube: "", facebook: "", instagram: "", x: "" },
  pages: { on: true, features: true, solutions: true, how: true, tour: true, pricing: true, faq: true, help: true, knowledge: true, updates: true, contact: true },
};
