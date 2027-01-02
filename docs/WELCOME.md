# Welcome experience

What people see after signing in: the screens of the three workspaces come apart into tiles, as at the end of the brand film, the SampBidx logo appears in the quiet room behind them, then the personal greeting in the same room, and the scene opens into the workspace. It is calm, silent and about 5 seconds long.

## What a person gets

`GET /auth/me` returns `welcome`, the finished plan of that person. The server works it out with `welcomeFor` (packages/core/src/welcome.ts):

- Steps (off at first; the Console can switch on "The way of a bid"): request, bid, clients and vendors, quotation, approval, follow-up, results. A step is left out when the person cannot use the feature behind it, and so is every message about it. Console Admins have four steps of their own.
- Name, photo or initials, role, team and organisation come from the profile. Without a usable first name the greeting stands without one.
- The hour, date and time zone are those of the device. Texts change each time; one does not come back before others had their turn.
- It is off when the Console switched it off (for all or for one workspace), when the feature `welcome_experience` is missing, when the organisation switched the effect off in the Design Studio, and while the workspace is locked.

| Version | When | Length |
| --- | --- | --- |
| Full | After signing in, and when the application is opened after a break | 5 seconds, 3 to 10 in the Console |
| Short: logo and greeting | Chosen by the person or the Console, animation "subtle", or opening one certain page after a break | At most 3.5 seconds |
| Still picture with greeting | Reduced motion on the device, or animation "off" | 4 seconds |

A step that stands for less than 0.75 seconds shows its title only. A refresh, another page or a second tab never plays it again. Skip, Escape and "Open my workspace" end it at once. The workspace loads below it as usual and never waits for it; when the server does not answer within 5 seconds the welcome goes away.

## Console

Console > Welcome experience (`/console/welcome`): on and off, tagline, steps, opening lines and steps per workspace, greetings by time of day, messages (add, change, remove, order, workspace, hour, module), logo and background, length, transition, single effects, the default for new users and whether people may choose for themselves.

Changes are kept as a draft that only the Console sees. "Play preview" shows the state of the page, also unsaved. "Publish" makes it count. Both are written to the audit log. An uploaded logo replaces the animated one in the welcome only, as a still picture; pictures are drawn again on the server and stored as WebP.

People choose for themselves in My account (My Security): as set, full, short or none. This needs "edit" on the feature and the Console's permission.

## For developers

- Settings: `SystemState.settings.welcome` with `live`, `draft` and `version`. Until something is published, the texts of the earlier greeting (`settings.greeting`) are taken over.
- API: apps/api/src/welcome. Player: apps/web/components/features/welcome. Look: apps/web/app/welcome.css.
- `COVER` in apps/web/lib/welcome.ts runs before the page is drawn and hides the ready-made shell until the welcome starts.
- A new step needs an entry in `WELCOME_STAGES` with the features it depends on, and an icon in `steps.ts`.
- `WELCOME_DESIGN` is the number of the design. `renew()` brings saved settings of an earlier one over: values that are still the old standard become the new standard, everything that was changed in the Console stays.
- New texts go into `apps/web/public/i18n/*.json`.
- Migration `20261230090000_welcome_experience` adds the feature to the plans; the rollback has the same name.
