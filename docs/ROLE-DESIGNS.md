# A design for every role

The whole application has one design. Every role, the Console and the Client and Vendor Workspace use the same menu, header, page heads, cards, tables, forms and windows. A role is known by one colour and by what its dashboard shows, not by another look.

| Role | Also called | Colour | Dashboard |
|---|---|---|---|
| Console Admin | Platform owner | Indigo, dark by default | `ConsoleHome.tsx` |
| Super Admin | Organisation owner | Blue | `SuperHome.tsx` |
| Admin | Bid Manager | Cyan | `AdminHome.tsx`, with the stages of a bid |
| Member | Bid Executive | Violet | `MemberHome.tsx`, with the own week |
| Client, Vendor | External workspaces | Blue, green | `external/portal` |

## Where things are

- `apps/web/app/roles.css`: colours and shapes per role, light and dark. The shells set `data-role`; the file only gives values, so an organisation theme (`data-look="theme"`) or a festival (`data-festival`) always wins.
- `apps/web/app/globals.css`: the shared parts. `--hero` is the colour of a page head (made from the accent), `--hero-bg` adds the tiles of the brand at its end, `--d1` and `--d2` are the colours of a dashboard.
- `apps/web/lib/sections.ts`: which sign a page gets, by its address.
- `apps/web/components/roles/index.tsx`: the signs (`Prop`) and the head of a dashboard (`Stage`).
- `apps/web/public/art/`: drawings for cards of the public website, chosen in the Console. The application itself does not use them.
- `apps/web/components/features/WidgetBoard.tsx`: the board every dashboard uses. The API of a page decides which widgets exist; the board only orders, hides and sizes what it is given.

## Look

- One head per page. It has one flat colour; a second head inside a card is quiet.
- Colour carries meaning: the accent for what can be pressed or is chosen, green, amber and red for states, chart colours for data. No gradients, glows, glass or drawings as decoration.
- Signs are flat, on a light tile in the tone of the subject (`color-mix` 11 to 14 %).
- Corners are 16 px for cards, 10 to 12 px for what lies inside. Headings are written like sentences, never in capitals.
- From 768 px the Quick Notes and SampConnect buttons stand in a strip of their own beside the page (`--dock`), so they never lie on content. On a phone the header opens the notes.
- A list that matters on a phone becomes cards there (`ops/RfqTable.tsx`); a wide table may scroll inside its card.

## Rules

1. **Access first.** A widget is only passed to the board when `can`/`canUse` allows it, and the API leaves the same part out. `GET /dashboard/hub`, `GET /dashboard` and `GET /ops/dashboard` never return a part without its right. When rights change, the open page asks for its figures again.
2. **A saved layout is never a right.** It is stored per person in `preferences.dashboard` (order, hidden, arrangement, widths). Reset removes it.
3. **Nothing overlaps.** Widgets sit in a grid measured by the room beside the menu (container queries). Rows are always filled (`packRows`).
4. **Motion has a purpose.** Bars and pages move once, when they appear. Everything stops with "reduced motion" of the device or the person's own setting.
5. The Bid Dashboard never shows turnaround times (TAT).

New page texts go into `apps/web/public/i18n/*.json`, one phrase per text node.
