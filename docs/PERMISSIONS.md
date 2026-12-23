# Permissions and inheritance

## Levels

| Level | Who | Sees |
| --- | --- | --- |
| Console Admin | The email chosen at `/console/setup` | Clients, plans, features, usage and Console audit. Never a client's RFQs, bids, prices or contacts |
| Super Workspace | Client administrators | Everything in their own organisation |
| Bid Manager | Members of a manager workspace | Their workspace and the executive workspaces that report to it |
| Bid Executive | Members of an executive workspace | Their own workspace's work |

## How access is calculated

On every API request the server calculates `effectiveAccess` (`packages/core/src/permissions.ts`):

1. A feature switched off in the Console is hidden for everyone.
2. Client allocation = plan features + client additions − client removals. Anything outside it is hidden.
3. The feature must allow the person's level (super, manager or executive).
4. A feature locked in the Console is shown but cannot be used.
5. For manager and executive workspaces, the Super Workspace's grant decides: Off, View, Edit or Full, and shown, shown but locked, or hidden. The level is capped at the feature's highest allowed access.
6. Dependencies cascade: if a feature needs another one the person cannot use, it is turned off too.

Every endpoint declares the feature and level it needs (`@RequireFeature`). Because the calculation runs per request, switching a feature off higher up takes effect on the next request below it. When a Super Workspace saves grants, `validateGrants` rejects anything the plan does not include or that goes above the allowed level.

## Commercial visibility

| Feature | Without it |
| --- | --- |
| See selling prices | Values, totals and pricing screens are removed from API responses |
| See purchase costs | Unit costs are replaced with "hidden"; the person cannot set costs, and previous values are kept |
| See margins and profit | Margin, markup, cost and profit figures are removed, including from approval warnings |

## Records inside a workspace

Feature rights decide what a person may do; ownership decides on which RFQs. A Bid Executive sees their own, shared and unassigned RFQs, and changes only those they own or were added to as collaborator or backup. Managers see their own desk. See [BID-WORKSPACES.md](BID-WORKSPACES.md) for ownership, locking and the approval rules.

## Onboarding Hub

| Level | Client Onboarding / Vendor Onboarding |
| --- | --- |
| View | Read submissions, documents and history. Tax and bank details are masked |
| Edit | Also edit, assign, change status, add notes, documents and pending actions, and add by hand |
| Full | Also see tax and bank details, approve, reject, merge and archive. Adding to the directory also needs edit access to Clients or Vendors |

Bid Executives see only submissions assigned to them. **Onboarding forms and connections** is a separate feature for connecting forms, rotating secrets, mapping, import and logs; it cannot be given to Bid Executives. A side the Console has not allowed is shown locked with the reason. The Console sees no submission, document or secret.
