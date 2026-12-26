# A design for every role

The four roles share one application, one menu and one set of components. What differs is the identity: colours, page head, cards, pictures, dashboard layout, welcome screen and page transition.

| Role | Also called | Identity | Dashboard |
|---|---|---|---|
| Console Admin | Platform owner | Dark navy, royal blue, metal; command deck | `ConsoleHome.tsx` |
| Super Admin | Organisation owner | Royal blue, white, glass | `SuperHome.tsx` |
| Admin | Bid Manager | Teal, blue; a belt with the stages of a bid | `AdminHome.tsx` |
| Member | Bid Executive | Coral, violet, sun; the own week | `MemberHome.tsx` |

## Where things are

- `apps/web/app/roles.css`: colours and shapes per role, light and dark. The shells set `data-role`; the file only gives values, so an organisation theme (`data-look="theme"`) or a festival (`data-festival`) always wins.
- `apps/web/lib/sections.ts`: which section picture and pair of colours a page gets, by its address.
- `apps/web/components/roles/index.tsx`: the pictures (`Prop`, `RoleScene`) and the head of a dashboard (`Stage`).
- `apps/web/public/art/`: 22 still 3D pictures (WebP). Made by the scripts in `tools/art`; no 3D library is loaded in the browser.
- `apps/web/components/features/WidgetBoard.tsx`: the board every dashboard uses. The API of a page decides which widgets exist; the board only orders, hides and sizes what it is given.

## Rules

1. **Access first.** A widget is only passed to the board when `can`/`canUse` allows it, and the API leaves the same part out. `GET /dashboard/hub`, `GET /dashboard` and `GET /ops/dashboard` never return a part without its right. When rights change, the open page asks for its figures again.
2. **A saved layout is never a right.** It is stored per person in `preferences.dashboard` (order, hidden, arrangement, widths). Reset removes it.
3. **Nothing overlaps.** Widgets sit in a grid measured by the room beside the menu (container queries). Rows are always filled (`packRows`).
4. **Motion has a purpose.** Pictures, bars and pages move once, when they appear. Everything stops with "reduced motion" of the device or the person's own setting.
5. The Bid Dashboard never shows turnaround times (TAT).

New page texts go into `apps/web/public/i18n/*.json`, one phrase per text node.
