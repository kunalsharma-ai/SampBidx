# The public website

`/` is a public website; the application stays at `/app`, the Console at `/console`. Both use the sign-in, sign-up, roles and rights that were there before. The website has no accounts of its own.

## The rule for everything that is added

> Treat SEO as a core part of website development, not a post-development activity. Every new page, section, service, product, blog, landing page or content update must follow the established SEO standards automatically. Maintain a consistent SEO framework throughout the entire website.

What this means in practice stands under [Search engines](#search-engines). A page that does not meet it is not finished.

## What visitors find

| Address | Page |
|---|---|
| `/` | Homepage: promise and real product, film, reasons, product screens, modules, industries, family of products, questions |
| `/features`, `/features/<area>` | The six areas of the product, each with a page of its own |
| `/solutions`, `/solutions/<industry>` | Who it is for |
| `/about`, `/how-it-works`, `/product-tour`, `/pricing` | The product |
| `/book-a-demo` | The demo form |
| `/faq`, `/help`, `/knowledge-base`, `/knowledge-base/<article>`, `/updates` | Help |
| `/contact` | Support and sales enquiries |
| `/privacy-policy`, `/terms`, `/pages/<address>` | Texts |
| `/login`, `/signup` | The pages of the application, in the look of the website |

- **Design**: "tiles and rooms". The page is a walk through full-colour rooms (`room r1` to `r4`, `rnight`) whose edges break into tiles; the tiles are drawn by `components/site/Board.tsx`. A screen changes into the next one tile by tile (`Turn.tsx`), the reasons are tiles that turn over, and a page change opens like a blind (`Glide.tsx`, View Transitions). Headings are Outfit, text is Plus Jakarta Sans.
- **Screens are always shown whole** in a laptop, tablet or phone (`Device` in `parts.tsx`). Never crop one, never lay one over another, and never put text on one. On a phone the pictures with a phone version show the application as it looks there.
- **Movement** follows the visitor: with reduced motion, or with motion off in the Console, everything simply stands there. Class names of the application's own CSS also apply on the website, so new class names need the prefix `s-` or a parent.
- **Film** (`public/site/film`): 41 seconds, loads only when somebody plays it, never starts with sound by itself. All pictures and the music were made for SampBidx. The silent preview plays only on a computer without reduced motion or data saving.
- **Two buttons** (bottom right): *SampConnect* opens the chat with an existing SampConnect account or leaves a message. It creates no account and does not pretend that somebody is online. *Help & Support* answers from the published questions and articles and says that it is automatic. On a computer they stand in the page margin, on a tablet and a phone they are a bar of their own at the bottom, so they never cover anything.
- **Colours**: SampBidx (the colours of the application), Midnight, Royal Blue, Lavender, Emerald, Warm Sand and Graphite. Each has four room colours (`rooms` in `SITE_THEMES`). The choice is kept in the browser and used by the login pages too. Signed-in people keep the theme of their account.
- Somebody who is signed in sees "Open workspace" instead of Login.
- Texts are in English. The application keeps its six languages.

- **Workspaces** (homepage, `/#workspaces`): the workspace of the organisation with what its Super Admin sees and decides, then the Client and Vendor Workspace. Entries of the kind *Workspaces* in the Console. **Super Admin, Bid Manager (Admin) and Bid Executive (Member) are roles, not workspaces: never write "Super Workspace", "Bid Manager Workspace" or "Bid Executive Workspace". Only clients and vendors have workspaces of their own.** Their entries moved to the archive.

## Managing it: Console > Public website

| Tab | What it does |
|---|---|
| Overview | On or off, new enquiries, what is not published yet |
| Content | Add, change, order, publish, unpublish, archive, restore, copy. "Preview drafts" shows the website with everything that is not published |
| Pictures | Own pictures (PNG, JPEG, WebP, GIF, SVG, 4 MB). A picture in use cannot be deleted |
| Enquiries | Everything visitors sent, with files, status, note, search and export |
| Search engines | The check of every public page, redirects, connections, and which pages brought enquiries |
| Settings | Colours, logo, buttons, support address, forms, plans on show, search engines, contact, social media, open pages |

Only Console Admins reach these pages and their addresses (`/api/console/site`). Every change is in the audit log.

**Built-in content.** Entries that came with SampBidx can be changed, archived and set back to the original, but not deleted. One that nobody touched follows new versions of the program; one that was changed stays as it is.

**Features.** An entry can name features it depends on. If one of them is switched off for the whole platform, the entry leaves the website by itself. Closing a page takes it out of menu, footer, sitemap and out of the links inside texts.

**Plans.** Names, prices, limits and features come from *Plans and Pricing*. Until plans are chosen in the settings, the website shows only the plan new accounts get, and only while public sign-up is open. Plans made for one client are never shown.

**Legal texts.** The privacy policy and terms are drafts and need a legal check. A text in *Console Settings* replaces them, on the website and in the sign-up form.

**Videos.** A demo without a video address plays real screens as a guided demo. Enter a YouTube, Vimeo or MP4 address to show a video instead. Only pages of the website may load the two video services (`apps/web/lib/frameHeaders.ts`).

**Switched off.** With "Public website" off, `/` opens the login as it did before, and all other public pages answer 404.

**New design.** The first start with this version moves the sections, reasons and links of the earlier homepage to the archive, once, and puts the built-in entries in the new order. Entries written in the Console stay and come after them. Everything in the archive can be read and restored.

## Search engines

| Part | How it works |
|---|---|
| Title and description | Every page of a fixed kind: *Settings > Search engines*. Every area, industry, article and text page: its own fields, or else its title and summary |
| Main search term | One per page, and no two pages with the same one. The check says so when two pages compete |
| Address | Short, lower case, words with hyphens. When a published address changes, a permanent redirect (308, the same as 301 for search engines) is made by itself |
| One H1, then H2 and H3 in order | The page parts do this. `Head` writes the H1 |
| Canonical address, Open Graph, X card | `meta` in `lib/site.ts`. `WEB_ORIGIN` must be right |
| Structured data | Organization, WebSite, SoftwareApplication, VideoObject, BreadcrumbList, FAQPage, Article. Only what the page shows. No ratings and no reviews, because there are none |
| `sitemap.xml`, `robots.txt` | Made from what is published, with pictures and the film. The application, Console and API are closed |
| Pictures | `alt` says what the screen shows. Width and height are always set. WebP with a small version |
| Connections | Google Search Console, Bing, Google Analytics 4, Google Tag Manager: enter the code in the settings. Nothing is loaded from Google before the visitor accepts in the cookie notice, and there is no notice while no code is saved |
| What is counted | Film played, account started, demo booked, message sent. The page a visitor came to first is saved with the enquiry |

**A new page needs**: a purpose no other page has, a title of 20 to 60 characters and a description of 70 to 160, one main search term that stands in both, at least 120 words of its own, a link from another page, a place in the breadcrumbs, and no entry under "Must be corrected" in the tab *Search engines*.

**Not allowed**: industry or city pages that repeat the same text with another word, hidden text, bought links, invented numbers, customers or reviews, promises of a place in the results.

## Enquiries

**Demo** (`/book-a-demo`): name, business e-mail, company, number, country, industry, requirements, preferred day within 90 days and time with the time zone of the visitor. Goes to the sales address if one is set. The time is a wish; the team confirms it.

1. The form checks name, e-mail, subject and question. Up to 3 files, 5 MB each, 8 MB together: PDF, Office, pictures, text. The content of a file must match its type.
2. The enquiry is stored with a number (`W-0001`) and Console Admins are notified.
3. It goes through the platform mail server (Console > Email) to the address in the website settings (filled in from `SITE_SUPPORT_EMAIL` until another one is saved), or else the support address in Console Settings. The visitor is the reply address.

If no address or mail server is set, the enquiry is still stored and the Console says that no mail went out. Visitors get a confirmation on the page, not by mail. There is no mailbox reading.

Against abuse: a hidden field, a minimum time, 5 messages per hour and visitor, limits per address and in total, duplicates, a link count that sends a message to *Spam*, and the captcha of the sign-up form when it is set up.

## Code

| Part | Where |
|---|---|
| Kinds of content, fields, settings, checks, search | `packages/core/src/site.ts`. The API checks and the Console forms are made from this list |
| Check for search engines | `packages/core/src/siteSeo.ts` |
| Built-in content | `apps/api/src/site/content-pages.ts`, `content-solutions.ts`, `content-help.ts` |
| API | `apps/api/src/site/` (`public-site`, `console-site`, `site.service`, `enquiries`) |
| Pages | `apps/web/app/(site)`, `apps/web/components/site`, `apps/web/lib/site.ts` |
| Console | `apps/web/components/console/website` |
| Tables | `SiteEntry`, `SiteSetting`, `SiteEnquiry`, `SiteFeedback`; migration `20261228200000_public_website` and `20270201090000_website_demo_requests`, both with rollback |

**New kind of content or field:** add it to `site.ts`; form and checks follow. **Another page of a fixed kind:** add a route in `(site)`, a line in `SITE_PAGES`, its address in `WEBSITE` of `frameHeaders.ts`, then title, description and search term in `content-pages.ts`.

**Style sheets.** The styles of the application are loaded here too. Do not use its class names (`side`, `card`, `panel`) in parts of the website.

**It is not in the Control Center.** Rules there are for companies, plans and people inside the application. A visitor has none of these, so the website has its switches in its own settings. Its addresses are in the registry (`pnpm registry`).

**Product screens** in `apps/web/public/site/screens` are pictures of the real application with an invented company, 2000 × 1250 pixels, each with a smaller `-s` version, some with a phone version `-m` (640 × 1313, listed as `ON_PHONE` in `parts.tsx`). Take new ones after larger design changes. Never use a client's data.

## Before going live

- `WEB_ORIGIN` must be the public address. Links, sitemap and shared pictures use it.
- Console > Public website > Settings: address for enquiries, contact, plans on show.
- Have the privacy policy and the terms checked.
- Enter the codes for Search Console, Bing and Analytics, then send `/sitemap.xml` to Search Console and Bing.
- The address of SampCode is not set. Its tile has no link until one is entered under Content > Our ecosystem.
