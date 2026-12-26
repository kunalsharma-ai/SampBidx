# Control Center: the Console Admin decides about everything

Console > Control Center (`/console/control`). Every module, menu entry, page, form, field, dashboard part, list, integration and address of the server is in one registry, and the Console Admin can open, limit or close each of them for everyone, a plan, a role, a company, a workspace or one person. The server enforces it; the pages only show the result.

It extends what was there. The Feature Library, plans, company features, four roles, workspaces and single rights stay the same and are read by the same guard. The Console switches of a company and this page write the same data.

## Who decides

Console Admin > Super Admin > Admin > Member. "Manager" and "Executive" in older requests are Admin and Member. A Super Admin shares out what the Console leaves, an Admin what the Super Admin leaves. No address of a company can write a rule of the Console.

## How a rule works

A rule is one row of `ControlRule`: a part, a scope and what happens.

| Scope | For whom |
|---|---|
| GLOBAL | everyone |
| PLAN | all companies on a plan |
| ROLE without a company | a role everywhere |
| TENANT | one company |
| WORKSPACE | one workspace and those below it |
| ROLE with a company | a role there |
| USER | one person |

- The list goes from wide to narrow. The narrowest rule counts, except where a wider one is strict ("Nothing below may open it again", the usual setting). A strict rule can only be made stricter further down.
- States: **on**, **read only**, **locked** (shown with a lock) and **off**. Not every part has all of them.
- A rule can begin and end at a set time.
- Plain on, off and locked of a feature for everyone, a plan or a company is stored where it always was (`Feature`, `Plan.features`, `Tenant.extraFeatures` and `removedFeatures`).
- Rules count from the next request on. Open pages are told through the live connection and change by themselves.

## What closing means

| Part | Effect |
|---|---|
| Feature or module | menu entries, pages, addresses, API keys, imports, exports and background jobs of it stop. Features that need it stop too and are listed before saving |
| Section, entry or page | gone or locked in the menu, and closed when its address is typed in. Addresses of the server used only by closed pages answer 403. An address that an open page also needs keeps working: to stop the data itself, switch off the feature |
| Form | read only or off; its addresses refuse to save |
| Field | hidden, locked, renamed, required, with a usual value, length, number or pattern. The server drops hidden and locked values, so the stored value stays |
| List or entry | closed or read only, for everyone or some; a closed entry cannot be chosen for new records and stays on old ones |
| Address | that one action answers 403 |

Nothing is deleted, whatever is closed. Closing something critical first answers 409 with the plan: companies, people, pages and dependent features. The page shows it and asks for confirmation. Sign-in, sign-out and the Console itself cannot be closed.

**Fields saved with their whole form.** 388 of the 871 saved fields belong to forms that replace the whole record. Leaving one out would empty it, so these can be renamed, required and checked, but hidden or locked only with the whole form. They carry a lock in the list.

## Own fields

`CustomField` adds text, long text, number, date, choice and yes/no fields to clients, vendors, bids and contact persons, for every company or one. Values are in `CustomValue`, are checked on the server, and stay when the field is taken off the form.

## History

`ControlChange` keeps who changed what, for whom, before and after, and why. A database trigger refuses changing or deleting rows. "Take back" writes a new change. The usual audit log has an entry too.

## Adding something new

Nothing can be built outside of this. The registry is written from the source code:

```
pnpm registry          # after adding a page, menu entry, form, field, dashboard part or address
pnpm registry:check    # fails when it is out of date
```

- **Field**: write `<Field label="Tax ID">` (or `Input`, `Select`, `Textarea` with `aria-label`, `Toggle`, `ToggleRow`). The build gives it its name.
- **Menu entry and page**: add them to `components/shells/menu.tsx`.
- **Address**: write the controller, and its line in `apps/api/src/access/route-access.ts`.
- **Feature**: add it to `SYSTEM_FEATURES` in `packages/core/src/permissions.ts` with `dependsOn`, put it on its pages and addresses, and check `closedTenantIds(prisma, "<feature>")` in background jobs.
- **Form with own markup**: a raw `<input>` is not found. Use the shared parts, or `useFieldControl`.

`controls.test.ts` (core) fails when the registry is out of date, `feature-control.e2e.test.ts` when a running address is not in it. New parts appear under "New parts" in the Console after the update, until somebody marks them as seen.

A field that is given another label becomes another part, so its rules no longer apply. Rename in the Control Center instead, or move the rule.

## Limits

- Single countries cannot be closed, only the whole list. States and cities are shared by all companies.
- Search, filter and preview fields can be hidden and renamed; there is nothing to enforce, because nothing is saved.
- File imports and the quick "add client" box in a bid do not ask for required own fields. Own field values are not kept in a bid draft.
- Parts of the Console itself are not in the registry: only the Console Admin uses them.

## Where it is

`packages/core/registry` (scanner and build step), `packages/core/src/controls.ts` (which rule counts), `apps/api/src/controls` and `common/control.store.ts` (rules, history, enforcement through `auth.guard.ts`), `apps/web/lib/controls.tsx`, `apps/web/components/console/control`. Migration `20261228200000_feature_control` with rollback.
