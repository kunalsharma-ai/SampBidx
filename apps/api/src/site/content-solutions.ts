import type { SiteData } from "@sampbidx/core";

/*
 * The pages for industries and for groups of features. Every sentence names something that SampBidx does today: the
 * services and questions are the ones of the built-in catalogue (apps/api/assets/catalogue), the rest is in docs/.
 * A page for another industry needs a text of its own. Never copy one and change the name.
 */
const shot = (n: string) => `/site/screens/${n}.webp`;
interface Page { key: string; slug: string; title: string; headline: string; text: string; icon: string; image: string; points: string[]; body: string; faqs: string[]; focus: string[]; seoTitle: string; seoText: string; needs?: string[] }

const OPEN = "### Opening this industry for you\nA new organisation starts with Market Research. Other industries are opened for your organisation by the SampBidx team, so that your forms show only what you sell. Tell us which ones you need when you [book a demo](/book-a-demo).";

export const INDUSTRIES: (Page & { groups: string[] })[] = [
  { key: "research", slug: "market-research", title: "Market research", icon: "globe", image: shot("bid-countries"), headline: "Bid management for market research and fieldwork",
    text: "Quote surveys, groups, interviews and sample across countries, with length, incidence and feasibility where they belong.",
    points: ["One row per country with sample, length and audience", "Rate cards by length, incidence and country", "Vendor requests that never name the client", "Feasibility from your own panel and your vendors"],
    groups: ["group-bids", "group-vendors", "group-quotes"], faqs: ["faq-new-bid", "faq-rfqs", "faq-price-ways", "faq-vendors"],
    focus: ["market research bid management", "fieldwork RFQ software", "sample company quotations", "multi-country study pricing"], seoTitle: "Market research bid management software", seoText: "SampBidx handles market research bid management: multi-country specifications, CPI rate cards, feasibility, vendor quotes and designed quotations.",
    body: `### A request with twelve countries is twelve small bids
A client asks for a tracker in Germany, France and ten more markets. Each country has its own sample, length and audience, and some of them cannot be delivered at all. In a spreadsheet, one changed interview length means an afternoon of corrections.

In SampBidx the specification is a table with one row per country. Change a value for one country, or for all of them at once. Lock a country that is agreed. Mark one as best effort, or leave it out of the quotation with a reason the client can read.

### The form follows the method
An online survey is counted in completes, a focus group in groups, a transcript in hours. The form asks for what the method needs, and the price table and the PDF use the same unit. Online, telephone and face-to-face studies, communities, mystery shopping, recruitment, scripting, data processing and translation all have their place in the built-in catalogue.

### Prices from your own rate card
Upload a rate card once and the price follows length, incidence, country and sample size. Where no row fits, SampBidx says so and leaves the price open instead of guessing. You can also [ask several vendors](/features/vendor-management) at the same time. They answer through a link and do not learn who the client is.

### Feasibility before the promise
Bring together what your own panel can deliver and what your vendors offer, per country and with overlap taken into account. The person who signs the quotation sees what the number rests on.

### After the client says yes
Scope changes during fieldwork are normal. A change order prices the difference, goes through approval and is accepted by the client on record. With SampTrek connected, the won study moves on to project management without being typed again.` },
  { key: "marketing", slug: "digital-marketing", title: "Digital marketing", icon: "trending-up", image: shot("bid-pricing"), headline: "Quotation software for digital marketing agencies",
    text: "Turn briefs for search, social, content and campaigns into clear offers, with monthly fees, one-time work and advertising budget kept apart.",
    points: ["SEO, PPC, social, content and campaign services built in", "Price per month, campaign, page or hour", "Briefing questions for goals, platforms and budget", "Follow-ups that do not depend on memory"],
    groups: ["group-quotes", "group-clients", "group-contact"], faqs: ["faq-quotation", "faq-revise", "faq-versions", "faq-new-client"],
    focus: ["digital marketing quotation software", "agency proposal tracking", "marketing agency pricing", "campaign quotations"], seoTitle: "Digital marketing quotation software", seoText: "Digital marketing quotation software for agencies: briefs, monthly and one-time prices, approvals, designed PDFs and follow-ups in one place.",
    body: `### Briefs arrive in every shape
One prospect writes three lines on LinkedIn, the next sends a brief of fourteen pages. Both expect an answer this week. SampBidx gives each of them a number, an owner and a date, so the small one is not forgotten while everybody works on the large one.

### Ask the questions once, in the same order
For digital marketing the bid form asks for the campaign objective, target market, platforms, duration, advertising budget, content and creative needs, deliverables and how often you report. What the client did not say stays visibly open. You see what to ask before you price.

### Keep fees and media apart
Use one line for the monthly management fee, one for the set-up and one for creative work. Units such as month, campaign, page, word and hour are there from the start. Taxes, discounts and advance payment are worked out below the lines, and your cost and margin stay visible only to the people who may see them.

### Offers that look like your agency
Choose one of eleven designs for the document and add your logo, colours and terms. The same quotation is available as PDF and Word. When the client wants a smaller package, make a new version. The first one keeps its number, price and document.

### The second contact wins the work
Plan the next step when you send the offer. SampBidx reminds the owner before it is due and keeps a ready text at hand. In [analytics](/features/analytics-and-reporting) you see which services you win, which you lose and the reasons your team recorded.

${OPEN}` },
  { key: "it", slug: "it-software-development", title: "IT and software development", icon: "database", image: shot("bid-detail"), headline: "Bid management for IT services and software projects",
    text: "From a loose idea to a priced scope: modules, milestones, hosting and maintenance in one bid that the whole team can read.",
    points: ["Web, mobile, ERP, CRM, cloud, testing and support services", "Price by milestone, hour, month or project", "Requirements for modules, roles and integrations", "Approval before a fixed price leaves the house"],
    groups: ["group-bids", "group-quotes", "group-team"], faqs: ["faq-progress", "faq-assign", "faq-versions", "faq-responsibility"],
    focus: ["IT bid management", "software project quotation", "IT services proposals", "milestone pricing"], seoTitle: "IT bid management for software projects", seoText: "IT bid management with SampBidx: collect requirements, price milestones and maintenance, get approval and keep every version of the offer.",
    body: `### A fixed price rests on what was written down
Software offers go wrong quietly. An integration was mentioned in a call, the estimate was made without it, and nobody notices before the contract. In SampBidx the requirement, the estimate and the offer are one record, and every change carries a name and a time.

### Requirements with a structure
The form for IT and software development asks for the type of application, scope, technology, database, integrations, user roles, modules, milestones, testing, hosting, maintenance and timeline. You can add questions of your own. Answers that are for your team only are marked as such and never reach the client's document.

### Several people, one estimate
The bid has one owner. Architects, testers or a finance colleague can help on the same bid, and [workload](/features/team-management) shows who still has room this week. Discussion stays on the bid, next to the files it is about.

### Milestones, hours and running costs
Price the build by milestone or project, the support by month and extra work by hour. All of it goes into one quotation with the right totals. If a partner builds a part, ask for a price through vendor requests and compare the answers side by side.

### Nothing leaves without a second look
A manager approves the offer or sends it back with a comment. When an approved price changes, the approval has to be given again. The client can read and accept the offer through a secure link, without an account.

${OPEN}` },
  { key: "finance", slug: "finance-accounting", title: "Finance and accounting", icon: "calculator", image: shot("quotations"), headline: "Quotations for accounting, payroll and tax services",
    text: "Quote recurring work by transactions, entities or employees, and keep engagement terms, approvals and renewals in order.",
    points: ["Bookkeeping, payroll, tax, audit support and CFO services", "Price per month, transaction, employee or report", "Terms that follow the service", "Strict rights for costs and margins"],
    groups: ["group-quotes", "group-clients", "group-setup"], faqs: ["faq-permissions", "faq-safe", "faq-quotation", "faq-bid-history"],
    focus: ["accounting services quotation", "payroll quotation software", "finance proposals", "recurring service pricing"], seoTitle: "Accounting services quotation software", seoText: "Prepare an accounting services quotation with volumes, entities and terms in place, get it approved and keep the full history of every price.",
    body: `### The price depends on volume, so ask for it first
Two companies of the same size can need very different bookkeeping. The form for finance and accounting asks for the service, the number of transactions, the entities, the accounting software, the tax jurisdiction, the payroll headcount, the reports and the length of the engagement. These are the facts a fair monthly fee rests on.

### Recurring fees and one-time work
Price payroll per employee, bookkeeping per month or per transaction, and a catch-up of last year as one project. Each line names its unit, so the client understands the invoice before it arrives. Tax is worked out on the offer, and totals can be written in words as well.

### Terms that belong to the service
SampBidx keeps approved clauses in a library and picks the ones that fit the industry and the service. Mandatory clauses stay in. Agreements with a term show up before they run out, so a renewal is a conversation and not a surprise.

### Who may see what
Costs, margins and client prices have rights of their own. The server checks each request, and a value that somebody may not see never leaves it. The history shows who changed a price, when, and what it was before. It cannot be edited.

### Fewer exceptions
Discounts and special terms go through approval. The decision and its comment stay with the offer, which helps when somebody asks a year later why this client pays less.

${OPEN}` },
  { key: "saas", slug: "saas", title: "SaaS products and solutions", icon: "layers", image: shot("quotation-compare"), headline: "Quotations for SaaS licences, set-up and support",
    text: "Combine licences, implementation, training and support in one offer, and know which modules, users and terms were promised.",
    points: ["Licences, implementation, training and support", "Price per user, licence, month or year", "Modules, billing frequency and renewal on record", "Every version of a negotiated deal"],
    groups: ["group-quotes", "group-clients", "group-insight"], faqs: ["faq-versions", "faq-revise", "faq-sent", "faq-relationships"],
    focus: ["SaaS quotation software", "software licence quotes", "SaaS deal pricing", "subscription quotation"], seoTitle: "SaaS quotation software for larger deals", seoText: "SaaS quotation software for deals that need more than a price page: licences, set-up, training, support, versions and approval in one record.",
    body: `### Larger deals leave the price page behind
Forty users and one module is a click. Four hundred users with single sign-on, a migration and a support level is a negotiation. SampBidx is for the second kind: several rounds, several people and a document that has to be exactly right.

### One offer, several kinds of price
Licences are counted per user or licence, set-up as a project, training per session and support per month or year. All of them stand in the same quotation. The form asks for the subscription type, number of users, modules, implementation scope, integrations, support level, billing frequency, contract duration and renewal.

### Round three is not round two
Each revision is a version with its own number, price and document. When the client accepts, you know which one they mean. Discounts above what you allow go through approval first, and the decision stays visible.

### Products and prices from a rate card
Keep a rate card per product or per service. A card for one product wins over the general one. The bid tells you why a price was taken, which makes the answer easy when sales and finance disagree.

### What happens after the offer
Plan the follow-up, send the document from your own address and record the result with its reason. Over a few months, [won and lost analysis](/features/analytics-and-reporting) shows whether you lose on price, on missing functions or because nobody called back.

${OPEN}` },
];

export const GROUP_PAGES: Record<string, Omit<Page, "key" | "icon" | "image" | "points" | "title" | "text"> & { related: string[] }> = {
  bids: { slug: "bid-management", headline: "RFQ management from request to result", related: ["solution-research", "solution-it", "solution-managers"], faqs: ["faq-rfqs", "faq-new-bid", "faq-assign", "faq-bid-history"],
    focus: ["RFQ management software", "bid tracking", "tender management", "bid management tool"], seoTitle: "RFQ management software for bidding teams", seoText: "RFQ management software that turns requests into bids with a number, an owner and a deadline, and keeps every file, version and decision together.",
    body: `### What bid management has to solve
Most bids are not lost in the last round. They are lost in the first hour, when a request sits in a mailbox of somebody who is on holiday. RFQ management means that every request is seen, checked and owned, whoever received it.

### From an e-mail to a bid
Paste the client's e-mail or open the saved file. SampBidx reads countries, sample, audience and deadline where the text names them, and you correct what it got wrong. It compares the request with earlier ones and points out a possible duplicate before two people work on it. Lists from Excel or CSV come in through an import that checks each row first.

### One number, one page
A bid gets its number before you type anything. From then on its page holds the specification, the price, the quotation, the submission, the follow-ups, the files and the discussion. The next step is always at the top. Unfinished forms save themselves and wait as drafts.

### A clock that knows your working hours
The turnaround time starts when the request was received. It counts your working hours and holidays, warns the owner early and the manager when time runs short. An extension needs a reason, and the turnaround report shows where time really goes.

### When the scope changes
After an award, a change order prices the difference, goes through approval and is accepted by the client. The original quotation stays as it was.

Read next: [how a bid moves through SampBidx](/how-it-works) or the guide [Process an RFQ](/knowledge-base/process-an-rfq).` },
  quotes: { slug: "quotation-management", headline: "Quotation and pricing management without loose files", related: ["solution-finance", "solution-saas", "solution-marketing"], faqs: ["faq-quotation", "faq-price-ways", "faq-revise", "faq-versions"],
    focus: ["quotation management software", "pricing management", "quotation approval", "rate card software"], seoTitle: "Quotation management software with approval", seoText: "Quotation management software with rate cards, vendor prices, margins, approval and eleven designs for PDF and Word. Every version stays on record.",
    body: `### Two ways to a price
Take prices from your own rate cards, or ask vendors and build your price on the answer you choose. Both ways end in the same table, so the quotation looks the same to the client. A person always makes the choice.

### Rate cards that explain themselves
Upload a card as Excel, CSV, Word, HTML or PDF with real text. Cards have versions and need approval before they count. When a bid takes a price from a card, it says which row was used and why. When nothing fits, it says that too.

### Margin for the right eyes only
Cost, margin, markup, minimum and set-up fees, tax, discount and advance payment are worked out in one place. Each of these values has its own right. Someone without it does not get a greyed-out number. The server never sends it.

### Approval that means something
Nobody approves their own work. An approver can accept, return or reject with a comment. If an approved price is changed afterwards, the approval ends and has to be asked for again. That is how the document the client reads stays the one your manager agreed to.

### A document you can be proud of
Choose one of eleven designs, with your logo and the client's. Export as PDF or Word, send it from your own e-mail address, or share a secure link where the client accepts, rejects or asks for a change.

### Versions instead of copies
Every revision keeps its number, price and document. You always know which version the client has in hand.

Guides: [Prepare a quotation](/knowledge-base/prepare-a-quotation) and [Update a quotation](/knowledge-base/update-a-quotation).` },
  clients: { slug: "client-management", headline: "Client management for teams that quote every week", related: ["solution-marketing", "solution-finance", "solution-leaders"], faqs: ["faq-new-client", "faq-client-history", "faq-relationships"],
    focus: ["client management for bids", "client history", "client directory", "client relationship ownership"], seoTitle: "Client management for bids and quotations", seoText: "Client management for bids: one directory with contacts, owners, classes, terms and the full history of what you quoted, won and lost.",
    body: `### Know the client before you quote
The first question on a new request is rarely about the price. It is: have we worked for them, what did we quote, and what came of it? In SampBidx the page of a client answers that in one view.

### One directory for everybody
Each company is listed once, with contacts, currency, payment terms, papers and logo. SampBidx checks for duplicates when somebody adds a company or imports a list. Contacts carry the role they play, so a quotation reaches the right people in To, CC and BCC.

### Classes with a reason
You set the rules for client classes, such as the value of won work or the number of requests. SampBidx applies them and shows the reason beside the class. A manager can set a class by hand, and has to say why.

### Who looks after whom
Each client and each bid names the person who brought the business. When a colleague takes over, the handover has a date. Earlier results stay with the person who earned them, and shared work can share the credit.

### Onboarding without typing
Send a form to a new client or vendor. They fill in their own details and attach their documents. You check the answers and add them in one step.

### A history that helps the next bid
Earlier quotations, discussions and results stand next to the new request. Earlier prices are shown to the people who may see them, and to nobody else.` },
  vendors: { slug: "vendor-management", headline: "Vendor management, from the first question to the order", related: ["solution-research", "solution-it", "solution-groups"], faqs: ["faq-vendors", "faq-price-ways"],
    focus: ["vendor management software", "vendor quotation comparison", "RFQ to vendors", "procurement for bids"], seoTitle: "Vendor management software for quotations", seoText: "Vendor management software for teams that buy before they sell: ask several vendors, compare prices side by side, negotiate and order on record.",
    body: `### Your price is only as good as theirs
When part of the work is bought, the quotation waits for somebody else's answer. Vendor management in SampBidx keeps that answer on the clock: who was asked, who has opened the request, who replied and who needs a reminder.

### Ask five vendors with one request
Choose vendors by country, method and capability. Each of them receives a request of their own with a private link. SampBidx checks the text for the name of your client before it goes out, so the vendor learns what is needed and not for whom.

### Compare like with like
Answers arrive in the same structure. Price, delivery time and terms stand side by side, together with the vendor's earlier rates and your margin for each choice. SampBidx can weigh them by rules you set. It shows a score and its reasons, and leaves the decision to you.

### Negotiate, award, order
Ask for a better price, answer questions and compare the new version with the old one. When the decision is made, issue the purchase order from the same page.

### Learn who delivers
After a project, rate quality and punctuality. Together with response times this becomes a score with a history. The next request then starts with the vendors who earned it.

### A workspace for regular partners
Vendors you work with often can get their own workspace, separated from everything else, where they find requests, orders and messages addressed to them.` },
  team: { slug: "team-management", headline: "Team management for Bid Managers and Bid Executives", related: ["solution-managers", "solution-executives", "solution-groups"], faqs: ["faq-assign", "faq-productivity", "faq-performance", "faq-pending"],
    focus: ["bid team management", "workload balancing", "bid assignment", "employee work status"], seoTitle: "Bid team management, workload and results", seoText: "Bid team management with clear owners, a live view of workload, targets and fair results that come from finished work, not from keystrokes.",
    body: `### Three workspaces, one set of records
A Super Admin sees the whole organisation. A Bid Manager sees the bids, approvals and deadlines of the team. A Bid Executive starts the day with their own work. They look at the same records, each with their own rights and their own start page.

### Give the work to somebody who has room
Workload weighs the open bids of each person by priority and deadline. SampBidx suggests who could take the next one and gives its reasons. You decide, and the new owner is told at once. Bids that nobody owns stand out until somebody does.

### One owner, several helpers
Each bid has one person who answers for it. Colleagues can help, a backup can step in, and others may only read. When a bid changes hands, the history keeps the earlier owners.

### Results without surveillance
Work status counts finished bids, costings and follow-ups per person and day. It takes them from the records. SampBidx does not record keys, clicks or mouse movements. Members see their own figures, managers those of their team.

### Targets and recognition
Set targets, choose the weights of a scorecard and follow the leaderboard over a month, a quarter or a year. Final rankings are frozen, so nobody can change last quarter's result.

For managers: [Assign a bid](/knowledge-base/assign-a-bid). For everybody: [Understand your dashboard](/knowledge-base/understand-your-dashboard).` },
  insight: { slug: "analytics-and-reporting", headline: "Bid analytics that lead back to the bid", related: ["solution-leaders", "solution-managers", "solution-saas"], faqs: ["faq-progress", "faq-performance"],
    focus: ["bid analytics", "win rate reporting", "won and lost analysis", "bid performance reports"], seoTitle: "Bid analytics and win rate reporting", seoText: "Bid analytics for win rate, turnaround, revenue and reasons for lost bids. Open the bids behind every figure and export what you need.",
    body: `### Every number has bids behind it
A win rate is only useful when you can ask which bids it counts. In SampBidx you choose a figure and get the list. That ends most discussions about whose spreadsheet is right.

### The Bid Dashboard
Received, under review, submitted, won, lost and still open, for any period, compared with the time before. It also lists what needs attention today: bids without an owner, with a close deadline or without an answer.

### Questions the reports answer
- How many requests become quotations, and how many of those are won?
- How long do we need from request to quotation, and where does a bid wait?
- Which clients, countries and services bring the work?
- Why do we lose? Your team records the reason with each result.
- What was confirmed, invoiced and collected?

### Pages for each subject
Bids, won and lost, revenue, turnaround, vendors, people and clients have pages of their own. Filters can be saved as a view. What you see follows your rights, so two people can look at the same page and see different totals.

### Reports that arrive by themselves
Start from a ready report or build your own, and send it on a schedule. Everything can be exported as Excel, CSV or PDF.

Want to see it first? The [product tour](/product-tour) shows these pages with the data of an invented company.` },
  contact: { slug: "follow-ups-and-email", headline: "Quotation follow-up that does not depend on memory", related: ["solution-executives", "solution-marketing"], faqs: ["faq-sent", "faq-pending"],
    focus: ["quotation follow-up", "follow-up reminders", "sales e-mail from own server", "quotation tracking"], seoTitle: "Quotation follow-up, e-mail and reminders", seoText: "Plan each quotation follow-up when you send the offer, get reminded in time and send from your own mail server with a log of every delivery.",
    body: `### Silence is rarely a no
Many quotations end without an answer. Often the client was busy and nobody asked again. SampBidx makes the next contact part of sending the offer: pick a date, and the owner is reminded before it is due.

### Start with what is overdue
The follow-up page sorts by urgency. Overdue contacts come first, then the ones for today. Each entry opens the bid, the quotation and the last message, so you call with the facts in front of you.

### Ready texts, your words
Use prepared messages for a first reminder, a question about the decision or a revised offer. Change them as you like before they go out. You can keep templates for the whole organisation in the Design Studio.

### Your own address, your own server
Quotations leave through your company's mail server, with your address and signature. The log shows what was accepted, what failed and why. Prepare an e-mail in the evening and let it arrive in the morning of the client, with time zones and holidays taken into account.

### Notices for the team
Assignments, approvals and deadlines reach the person they concern, in the application and by e-mail. Everybody can set quiet hours.

### Chat beside the bid
If your company uses SampConnect, the team chat opens inside SampBidx, also about one bid.` },
  setup: { slug: "access-and-settings", headline: "Permissions, lists and design in your own hands", related: ["solution-finance", "solution-groups"], faqs: ["faq-permissions", "faq-safe", "faq-super", "faq-look"],
    focus: ["permissions for bidding teams", "role based access", "master data management", "workflow automation"], seoTitle: "Roles and permissions for bidding teams", seoText: "Set permissions for bidding teams per person and action, keep your own lists and templates, and change rules on the screen instead of in code.",
    body: `### Rights per person, per action
Start with a template such as Bid Manager or Finance User. Then allow or remove single actions: view, create, edit, approve, export. Access can end on a date by itself. The server checks each request, so a hidden button is never the only protection.

### Master Data
Industries, services, methods, countries, units, reasons and currencies stand behind the lists in every form. They are filled from the start. Add your own entries, also from inside a form, or import them from Excel.

### Workflow control
Name the stages your team uses and switch off the others. Decide which values need an approval, when a reminder goes out and what makes a bid ready to send. Small automations follow the pattern "when this happens, do that", without code.

### Templates and design
Themes for the application, designs for e-mails and quotations, your logo, your colours. Try a change before others see it, and go back to an earlier version when you like the old one better.

### Nothing disappears
Records are archived instead of deleted, and the activity history tells who did what and when. Each organisation works in its own separate workspace. The SampBidx team manages plans and features and has no view into your bids or prices.

### Connected where it helps
SampForce, SampTrek and SampConnect connect with SampBidx, and webhooks and an interface are there for your own systems.` },
};

/** Only what the application does today: see docs/SECURITY.md before you change a sentence. */
export const SECURITY = `### Signing in
- Passwords are stored as argon2id hashes. Nobody can read them, also not an administrator.
- A second step with an authenticator app is available for every account.
- After five wrong passwords an account is locked for 15 minutes.
- A session is a random key that the browser cannot show to other scripts. It ends by itself.

### Rights
- Every request to the server checks the organisation, the role and the rights of the person. Hiding a button is never the protection.
- Nobody can give another person more access than they have themselves.
- Purchase costs, margins and exports are rights of their own. Where a right is missing, the number is not sent at all.
- Clients and vendors work in separate workspaces and receive a copy that was made for them.

### Records
- The data of each organisation is kept apart in every query, and automatic tests try to cross that line.
- Changes are written to an audit log. The database refuses to change or delete its entries.
- Records go to an archive first. Deleting for good is a separate right.

### Data and files
- Two-step keys and the passwords of connected services are encrypted with AES-256-GCM.
- Backups of the database are encrypted before they are written.
- Requests are read by fixed rules on our own server. They are not sent to an AI service.

### What we do not claim
We name no certificate here that we do not hold. If your company needs a questionnaire answered or has found a weakness, [write to us](/contact?topic=support) and a person will answer.`;
export const ABOUT = `### What SampBidx is
SampBidx is a digital workspace for companies that answer requests with quotations. It follows a request from the day it arrives until it is won or lost, and keeps the specification, the price, the document, the decision and the result in one record.

It is made by Sampledge and is part of the Samp family of applications, next to SampForce for sales, SampTrek for projects, SampConnect for chat, SampCrew and SampCode. Each application works on its own. Where a company uses several of them, information moves on without being typed again.

### Who it is for
SampBidx began with market research, where a single request can hold a dozen countries with different samples, lengths and audiences. The same problems exist in digital marketing, IT and software development, finance and accounting and SaaS: a request, a scope, a price that several people touch, an approval and a client who wants an answer this week. The [solutions](/solutions) show how the forms, units and terms follow each of these industries.

### How we build it
- **The record comes first.** Figures, rankings and reports are counted from finished work. Nobody fills in a second list for the report.
- **People decide.** SampBidx compares, warns and suggests, and it shows its reasons. It does not choose a vendor, set a price or send an offer by itself.
- **Rights are checked on the server.** What a person may not see is not sent to their screen.
- **No surveillance.** Work status counts results. Keys, clicks and mouse movements are not recorded.
- **Nothing is lost by accident.** Records are archived, versions stay readable, and the history cannot be edited.

### What you see on this website
The screens are pictures of the real application with an invented company. A feature that is switched off or not ready is not shown. Prices and plans on the [pricing page](/pricing) come from the same place our team manages them, so they are always the current ones.

### Talk to us
[Book a demo](/book-a-demo) and bring one of your own requests. Or [create an account](/signup) and try it yourself. For everything else there is the [contact page](/contact).`;

export const pageOf = (p: { slug: string; headline: string; body: string; faqs: string[]; focus: string[]; seoTitle: string; seoText: string }): SiteData => ({ slug: p.slug, headline: p.headline, body: p.body, faqs: p.faqs, focus: p.focus, seoTitle: p.seoTitle, seoText: p.seoText, canonical: "", social: "", hide: false });
