# Templates & Design Studio

Menu section with ten entries under `/app/studio`. Super Admins manage everything; what Admins and Members may do is set under Organization Branding Studio > Who may do what. The feature key is `design_studio`.

## Where things live

| Part | Code |
|---|---|
| E-mail designs, sections, rendering | `packages/core/src/emailDesigns.ts`, the 81 activities in `emailLibrary.ts` |
| Placeholders, conditions, fallbacks | `packages/core/src/mail.ts` |
| Application themes and effects | `packages/core/src/appThemes.ts`, colours in `colors.ts` |
| Festivals, dates, clashes | `packages/core/src/festivals.ts` |
| Documents | `packages/core/src/designDocs.ts`, files in `apps/api/src/design/document-files.ts` |
| API | `apps/api/src/design`, all addresses begin with `/api/design` |
| Pages | `apps/web/components/studio` |

## E-mails

- A template is a list of sections in one of 10 designs. Changing the design keeps text and pictures.
- Draft, testing, published, scheduled, archived. "Active" means it is the default for an activity. Changes to a published template stay a draft until they are published.
- Placeholders: `{{key}}`, with a fallback `{{key|text}}`, and conditions `{{#if key}} … {{else}} … {{/if}}`. A message with an empty or unknown placeholder is not sent.
- Test mails and messages use the organisation's SMTP connection. "Accepted" means that the mail server took the message. Test mails do not count as usage.
- Account and security e-mails must keep their link or code; a template without it cannot be published.
- Shared parts reach every linked template when they change. A template that keeps its own version of a part is left alone.
- Automatic e-mails need a rule that a Super Admin wrote and switched on.

## Themes

- 22 ready themes plus the original look. A theme only changes design tokens, never data or permissions. Themes with unreadable colours cannot be saved.
- Who decides: Personal (default), By team, or Whole organisation. Order: running schedule, personal or team choice where allowed, organisation, original look.
- The sign-in page of an organisation (`/w/<name>`) wears its theme. The general sign-in page uses the last organisation of that browser.

## Festivals

- Off until a Super Admin switches on "Follow the calendar" and the events, or starts one by hand.
- A festival colours the menu everywhere. Banner, pictures and moving effects appear only on the sign-in page, the welcome, the main page, the dashboards and the studio's start page.
- Only one event shows at a time. The higher priority wins: organisation 400, national 300, regional 200, international 100. Every event's priority can be changed.
- The server works out dates in the organisation's time zone. When an event ends, the normal theme returns by itself.
- Reduced motion on the device, or animations switched off in the account, stop all moving effects.

### Dates that move

Fixed days and rules such as "fourth Thursday in November" are calculated. Dates of the lunar calendar are stored for the years below; a Super Admin can enter or correct any date, and the entered date wins. Events whose date can move are marked.

- India 2027: [staffnews.in, gazetted holidays](https://www.staffnews.in/2026/07/list-of-holidays-for-the-year-2027-gazetted.html), [sarkarijobs.com](https://www.sarkarijobs.com/government-holidays/india-2027/religious-festivals/), [hindu-blog.com](https://www.hindu-blog.com/2026/10/hindu-festivals-2027-calendar-important.html)
- India 2028: [truecalendar.com](https://truecalendar.com/public-holidays/india/2028) and Drik Panchang for New Delhi
- Sources differ by a day for Holi 2027 (23 March used, another calendar has 22) and the start of Navratri 2027 (30 September used, one source has 1 October). Eid depends on the sighting of the moon. Baisakhi 2028 has no date yet.

## Documents

Ten kinds in 11 designs, as PDF or Word. Values come from a bid. A document for vendors never contains the client's name or price. The quotation with approved prices is still made on the bid.

## History

Every saved state of templates, themes, events, parts, documents and settings is kept and can be restored. Restoring makes a new version, so nothing is lost.

## Rollback

`apps/api/prisma/rollback/20261227090000_design_studio.sql` removes the tables and columns of the studio.

## Typeface

SampBidX uses **Source Sans 3** everywhere: the application, the public website, sign-in, the client and vendor workspaces, quotations, terms and Word files. The Console and the technical look of the website use IBM Plex Sans. Themes can also choose Libre Franklin, Open Sans, Source Serif 4 or the font of the device.

- Do not bring back Plus Jakarta Sans, Space Grotesk, Outfit, Poppins, Inter, Nunito or Lora. They make a product look generated. Saved themes that name one of them get its replacement (`FORMER_FONTS` in `packages/core/src/appThemes.ts`).
- The letters of Source Sans 3 are small for their size. `apps/web/app/fonts.css` (`size-adjust`) and `apps/api/src/documents/faces.ts` (`FACE_GROW`) draw them 6 % larger, which keeps the line heights of every layout.
- Headings are 700 at most, with nearly normal spacing (`@theme` in `globals.css`).
- Saved terms settings and documents keep the value `POPPINS` / `poppins`. It means "the standard typeface".
- E-mails use fonts that mail programs have: Segoe UI, Arial, Georgia and others.
