# User & Access Management

One system for people, roles and modules. It extends the four roles of [PERMISSIONS.md](PERMISSIONS.md); there is no second user list.

## The chain

Console Admin > primary Super Admin > Super Admin > Admin > Member. Every person has one administrator above them (`User.managedById`; empty means directly under the organisation). What a person can use is their own access **cut to what everyone above them has**, worked out on every request. So a change at the top reaches everyone below in the same moment, and giving it back brings back what they had.

- **Console** sets how far each feature goes for a client (`Tenant.featureLimits`), on top of the plan. It can also manage the people of every client, suspend the primary Super Admin and appoint another one.
- **Primary Super Admin** has all of that and nothing more. Gives and takes modules for everybody.
- **Super Admin** starts with every module; settings on the account only take away. Manages other Super Admins only with that right.
- **Admin** manages Members, and other Admins only with that right. Never Super Admins.
- **Member** has no administration pages. Everybody sees **My access** and can ask for more there.

Nobody can change their own access.

## Modules, features, actions

A feature is given by level (View only, Work, Full access) or by single actions: View, Create, Edit, Delete, Approve, Export, Import, Manage, Configure. `packages/core/src/accessActions.ts` lists the actions a feature has; `apps/api/src/common/route-access.ts` names the action of every address. The guard checks both, whatever the screen shows.

**Adding a feature:** add it to the catalogue, give it actions in `accessActions.ts`, and add its addresses to `route-access.ts`. It then appears in every access screen by itself. A test fails for an address without a rule and for an action no address uses.

## Accounts

| State | Meaning |
| --- | --- |
| Suspended | Signed out, cannot sign in, reason kept. For a time |
| Deactivated | The same, for someone who does not need the app for now |
| Archived | The account is closed and can be restored, or deleted for good, see [ARCHIVE-AND-DELETE.md](ARCHIVE-AND-DELETE.md). People below move one step up and keep their access |

None of them uses a place of the plan, all of them can be restored, and none deletes a record.

## Before saving

Every change is planned first (`POST .../plan`): who changes, from what to what, and who below is affected. The same screen is used for one person, for many, for templates and for role defaults. A change with an end date goes back by itself (checked every minute, and on every request).

## History

`AccessChange` keeps the person, the change before and after, who did it, when, the note and the result, including refused attempts. The database refuses to change or delete a row. An earlier state can be put back, within what the administrator has today.

## Existing organisations

The migration `20261227150000_access_management` changes nobody's access. Existing Super Admins keep the right to manage Super Admins; new ones get it from the primary Super Admin. Existing people sit directly under the organisation until they are placed under someone. A rollback script is in `apps/api/prisma/rollback`.
