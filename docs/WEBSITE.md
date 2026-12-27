# The public website

`/` is a public website; the application stays at `/app`, the Console at `/console`. Both use the sign-in, sign-up, roles and rights that were there before. The website has no accounts of its own.

## What visitors find

| Address | Page |
|---|---|
| `/` | Homepage: promise, product screens, reasons, the way of a bid, features, demos, plans, questions |
| `/features`, `/solutions`, `/how-it-works`, `/product-tour`, `/pricing` | The product |
| `/faq`, `/help`, `/knowledge-base`, `/knowledge-base/<article>`, `/updates` | Help |
| `/contact` | Support, demo and sales enquiries |
| `/privacy-policy`, `/terms`, `/pages/<address>` | Texts |
| `/login`, `/signup` | The existing pages of the application |

- **Help & Support** (bottom right) answers from the published questions and articles: topics, a question, its answer, related questions, a search. It says that it is automatic. "Contact support" opens the enquiry form.
- **Colours**: seven themes, light, dark or like the device. The choice is kept in the browser and is used by the login pages too. Signed-in people keep the theme of their account.
- Somebody who is signed in sees "Open workspace" instead of Login.
- Texts are in English. The application keeps its six languages.

## Managing it: Console > Public website

| Tab | What it does |
|---|---|
| Overview | On or off, new enquiries, what is not published yet |
| Content | Add, change, order, publish, unpublish, archive, restore, copy. "Preview drafts" shows the website with everything that is not published |
| Pictures | Own pictures (PNG, JPEG, WebP, GIF, SVG, 4 MB). A picture in use cannot be deleted |
| Enquiries | Everything visitors sent, with files, status, note, search and export |
| Settings | Colours, logo, buttons, support address, forms, plans on show, search engines, contact, social media, open pages |

Only Console Admins reach these pages and their addresses (`/api/console/site`). Every change is in the audit log.

**Built-in content.** Entries that came with SampBidx can be changed, archived and set back to the original, but not deleted. One that nobody touched follows new versions of the program; one that was changed stays as it is.

**Features.** An entry can name features it depends on. If one of them is switched off for the whole platform, the entry leaves the website by itself. Closing a page takes it out of menu, footer, sitemap and out of the links inside texts.

**Plans.** Names, prices, limits and features come from *Plans and Pricing*. Until plans are chosen in the settings, the website shows only the plan new accounts get, and only while public sign-up is open. Plans made for one client are never shown.

**Legal texts.** The privacy policy and terms are drafts and need a legal check. A text in *Console Settings* replaces them, on the website and in the sign-up form.

**Videos.** A demo without a video address plays real screens as a guided demo. Enter a YouTube, Vimeo or MP4 address to show a video instead. Only pages of the website may load the two video services (`apps/web/lib/frameHeaders.ts`).

**Switched off.** With "Public website" off, `/` opens the login as it did before, and all other public pages answer 404.

## Enquiries

1. The form checks name, e-mail, subject and question. Up to 3 files, 5 MB each, 8 MB together: PDF, Office, pictures, text. The content of a file must match its type.
2. The enquiry is stored with a number (`W-0001`) and Console Admins are notified.
3. It goes through the platform mail server (Console > Email) to the address in the website settings (filled in from `SITE_SUPPORT_EMAIL` until another one is saved), or else the support address in Console Settings. The visitor is the reply address.

If no address or mail server is set, the enquiry is still stored and the Console says that no mail went out. Visitors get a confirmation on the page, not by mail. There is no mailbox reading.

Against abuse: a hidden field, a minimum time, 5 messages per hour and visitor, limits per address and in total, duplicates, a link count that sends a message to *Spam*, and the captcha of the sign-up form when it is set up.

## Code

| Part | Where |
|---|---|
| Kinds of content, fields, settings, checks, search | `packages/core/src/site.ts`. The API checks and the Console forms are made from this list |
| Built-in content | `apps/api/src/site/content-pages.ts`, `content-help.ts` |
| API | `apps/api/src/site/` (`public-site`, `console-site`, `site.service`, `enquiries`) |
| Pages | `apps/web/app/(site)`, `apps/web/components/site`, `apps/web/lib/site.ts` |
| Console | `apps/web/components/console/website` |
| Tables | `SiteEntry`, `SiteSetting`, `SiteEnquiry`, `SiteFeedback`; migration `20261228200000_public_website` with rollback |

**New kind of content or field:** add it to `site.ts`; form and checks follow. **Another page of a fixed kind:** add a route in `(site)`, a line in `SITE_PAGES`, and its address in `WEBSITE` of `frameHeaders.ts`.

**It is not in the Control Center.** Rules there are for companies, plans and people inside the application. A visitor has none of these, so the website has its switches in its own settings. Its addresses are in the registry (`pnpm registry`).

**Product screens** in `apps/web/public/site/screens` are pictures of the real application with an invented company, 1600 pixels wide, each with a smaller `-s` version. Take new ones after larger design changes. Never use a client's data.

## Before going live

- `WEB_ORIGIN` must be the public address. Links, sitemap and shared pictures use it.
- Console > Public website > Settings: address for enquiries, contact, plans on show.
- Have the privacy policy and the terms checked.
