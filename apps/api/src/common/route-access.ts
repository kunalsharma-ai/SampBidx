import { RECORD_ACTIONS, type AccessAction } from "@sampbidx/core";

/**
 * Which single action of which feature each address of the application API stands for. The guard checks it on every request,
 * so a person who may view and edit bids but not delete them is refused here, whatever the screen shows.
 *
 * Most addresses explain themselves: the feature comes from @RequireFeature and the action from the method and the path
 * (see `derive`). This list holds the others. test/access-management.e2e.test.ts goes through every address of the
 * running application and fails when one is neither listed, nor explained by its feature, nor open to everybody: a new
 * module therefore takes part in User & Access Management from its first day.
 *
 * "bids.edit"       the action this address needs
 * "a.edit b.create" the first is needed; the others are checked when the person has that feature
 * "own"             the person's own things, or rules of its own inside the handler
 * $company, $side, $space, $provider: the feature depends on the record or the address; the handler checks the level
 */
export const ROUTE_ACCESS: Record<string, string> = {
  // ---------------------------------------------------------------- Workflow & Process Guide
  "POST /process/steps/:key": "process_guide.view", "POST /process/bids/:rfqId/version": "process_config.manage", "POST /process/workflows": "process_config.create", "POST /process/workflows/:id/restore": "process_config.delete",
  // ---------------------------------------------------------------- bids and requests
  "POST /rfqs/extract": "rfqs.view", "POST /rfqs/:id/assign": "rfq_assignment.manage", "POST /rfqs/:id/archive": "rfqs.delete bids.delete",
  "POST /rfqs": "rfqs.create", "POST /ops/rfqs/from-inbox/:messageId": "rfqs.create", "POST /ops/rfqs/parse-email": "rfqs.create", "POST /ops/rfqs/check-duplicates": "rfqs.view",
  "POST /ops/rfqs/bulk": "bulk_operations.edit rfqs.edit", "GET /ops/rfqs/export": "bulk_operations.export bids.export",
  "POST /ops/rfqs/:id/claim": "rfqs.edit", "DELETE /ops/rfqs/:id/lock": "rfqs.view", "DELETE /ops/bids/:id/lock": "bids.view", "PUT /ops/rfqs/:id/team": "rfq_assignment.manage",
  "POST /ops/rfqs/:id/notes": "rfqs.view", "POST /ops/rfqs/:id/notes/:noteId/resolve": "rfqs.view", "DELETE /ops/rfqs/:id/attachments/:fileId": "rfqs.edit",
  "POST /ops/rfqs/:id/lock/override": "rfq_override.manage", "POST /ops/bids/:id/lock/override": "rfq_override.manage",
  "GET /ops/saved-filters": "own", "POST /ops/saved-filters": "own", "DELETE /ops/saved-filters/:id": "own",
  "GET /ops/settings": "bids.view", "PUT /ops/settings": "bids.configure", "PATCH /ops/team/:id": "rfq_assignment.configure", "POST /ops/remind/:rfqId": "rfq_assignment.manage",
  "GET /bid-form/next": "bids.view", "POST /bid-form/read": "bids.view", "POST /bid-form/rates": "bids.view", "GET /bid-form/drafts": "bids.view", "GET /bid-form/drafts/:id": "bids.view", "PUT /bid-form/drafts/:id": "bids.view", "DELETE /bid-form/drafts/:id": "bids.view",
  "POST /bid-form/clients": "bids.view clients.create", "POST /bid-form/clients/:id/contacts": "bids.view client_contacts.create", "PUT /bid-form/clients/:id/logo": "bids.view clients.edit",
  "POST /bids": "bids.create", "GET /bids/:id/recipients": "bids.view", "PUT /bids/:id/recipients": "bids.edit", "POST /bids/:id/assign": "rfq_assignment.manage", "POST /bids/:id/allocate": "bids.edit", "POST /bids/:id/costs": "bids.edit", "POST /bids/:id/pricing/preview": "bids.view", "POST /bids/:id/submit": "bids.manage", "POST /bids/:id/status": "bids.manage",
  "POST /bids/:id/approve": "approvals.approve bids.approve", "POST /bids/:id/return": "approvals.approve bids.approve", "POST /bids/:id/email": "mailer.manage",
  "POST /ops/reviews": "rfqs.edit", "POST /ops/reviews/:id/decide": "approvals.approve", "POST /ops/bids/:id/escalate": "approvals.approve", "POST /ops/bids/:id/approval-comment": "approvals.view",
  "POST /ops/rfqs/:id/vendors": "vendor_coordination.create", "POST /ops/bids/:id/submissions": "submissions.create", "POST /ops/follow-ups": "follow_up_tasks.create",
  "PATCH /bi/bids/:id/reason": "bids.edit", "GET /bi/records/export": "dashboard_export.view", "GET /bi/pages/:key/export": "dashboard_export.view",
  "GET /desk/bids/export": "dashboard_export.view bids.export", "GET /ops/analytics/export": "rfqs.view bids.export",
  "GET /bids/:id/360/summary": "bid_360_summary.export", "GET /bids/:id/documents/download": "pdf_documents.export", "POST /bids/:id/documents": "pdf_documents.create",
  "POST /bids/:id/change-orders": "change_orders.create", "POST /change-orders/:id/:step": "change_orders.approve",
  "POST /bids/:id/remarks": "bids.edit", "POST /bids/:id/client-reply": "bids.edit", "GET /bids/:id/mentionable": "bids.view",
  // ---------------------------------------------------------------- TAT, projects, vendors
  "POST /tat/bids/:id/extend": "tat.manage", "POST /tat/bids/:id/set": "tat.manage", "PUT /tat/settings": "tat.configure", "GET /tat/report/export": "dashboard_export.view tat.export",
  "GET /desk/projects/export": "dashboard_export.view pm_dashboard.export", "POST /desk/projects/sync": "pm_dashboard.manage", "POST /desk/projects/:id/link": "pm_dashboard.manage",
  "GET /desk/vendors/export": "vendor_export.export vendors.export", "GET /desk/vendors/requests/export": "dashboard_export.view procurement.export", "GET /desk/vendors/costings/:bidId/export": "dashboard_export.view procurement.export",
  "POST /desk/vendors/bulk": "vendor_import.edit vendors.edit",
  "PUT /desk/vendors/ranking": "vendors.configure", "POST /desk/vendors/ranking/apply": "vendors.configure", "POST /desk/vendors/eligible": "procurement.view", "POST /desk/vendors/distribute": "procurement.create", "PATCH /desk/vendors/requests/:id": "procurement.edit",
  "POST /desk/vendors": "vendors.create", "POST /desk/vendors/:id/priority": "vendors.edit", "POST /desk/vendors/:id/status": "vendors.edit", "POST /desk/vendors/:id/activity": "vendors.edit",
  "POST /procurement/rfqs/draft": "procurement.view", "POST /procurement/rfqs": "procurement.create", "POST /procurement/purchase-orders": "procurement.create",
  "POST /procurement/rfqs/:id/invite": "procurement.manage", "POST /procurement/rfqs/:id/send": "procurement.manage", "POST /procurement/rfqs/:id/close": "procurement.manage", "GET /procurement/invites/:id/link": "procurement.manage", "POST /procurement/invites/:id/rotate-link": "procurement.manage", "POST /procurement/invites/:id/remind": "procurement.manage",
  "POST /procurement/invites/:id/quote": "procurement.edit", "POST /procurement/invites/:id/negotiate": "procurement.edit", "POST /procurement/rfqs/:id/select": "procurement.approve", "POST /procurement/purchase-orders/:id/status": "procurement.manage", "POST /procurement/invoices/:id/decision": "procurement.approve",
  // pricing inside the bid: from a rate card or from vendor quotations
  "GET /bids/:id/costing": "bids.view", "POST /bids/:id/costing/calculate": "bids.view", "PUT /bids/:id/costing": "bids.edit", "POST /bids/:id/costing/apply": "bids.edit", "POST /bids/:id/costing/release": "bids.edit", "GET /bids/:id/costing/versions/:number": "bids.view", "POST /bids/:id/costing/request-card": "rate_card_pricing.view",
  // Vendor Quotations & Pricing Analysis
  "GET /vendor-quotes": "vendor_pricing.view", "GET /vendor-quotes/templates": "vendor_pricing.view", "POST /vendor-quotes/templates": "vendor_compare.configure", "DELETE /vendor-quotes/templates/:id": "vendor_compare.configure", "GET /vendor-quotes/:id": "vendor_pricing.view", "PATCH /vendor-quotes/:id": "vendor_pricing.view",
  "POST /vendor-quotes/:id/links": "vendor_links.create", "GET /vendor-quotes/:id/links/:linkId": "vendor_links.create", "PATCH /vendor-quotes/:id/links/:linkId": "vendor_links.manage", "DELETE /vendor-quotes/:id/links/:linkId": "vendor_links.manage", "POST /vendor-quotes/:id/links/:linkId/shared": "vendor_links.create",
  "POST /vendor-quotes/:id/invites/:inviteId/share": "vendor_pricing.manage", "POST /vendor-quotes/:id/email": "vendor_pricing.manage", "POST /vendor-quotes/:id/vendors": "vendor_pricing.create", "POST /vendor-quotes/:id/remind": "vendor_pricing.manage", "POST /vendor-quotes/:id/messages": "vendor_pricing.manage",
  "POST /vendor-quotes/:id/invites/:inviteId/evaluate": "vendor_compare.edit", "POST /vendor-quotes/:id/invites/:inviteId/revision": "vendor_compare.edit", "POST /vendor-quotes/:id/select": "vendor_compare.approve", "POST /vendor-quotes/:id/unselect": "vendor_compare.approve", "GET /vendor-quotes/:id/export": "vendor_compare.export",
  "POST /vendor-quotes/:id/invites/:inviteId/registration": "vendors.edit", "GET /vendor-quotes/:id/invites/:inviteId/twins": "vendor_pricing.view",
  "GET /bids/:id/vendor-pricing": "vendor_pricing.view", "GET /bids/:id/vendor-pricing/vendors": "vendor_pricing.view", "GET /bids/:id/vendor-pricing/vendors/:vendorId": "vendor_pricing.view", "POST /bids/:id/vendor-pricing/vendors": "vendor_pricing.view vendors.create", "GET /bids/:id/vendor-pricing/draft": "vendor_pricing.create", "POST /bids/:id/vendor-pricing/requests": "vendor_pricing.create",
  "GET /bids/:id/vendor-pricing/mail": "vendor_pricing.view", "POST /bids/:id/vendor-pricing/mail/preview": "vendor_pricing.view", "POST /bids/:id/vendor-pricing/mail": "vendor_pricing.manage", "POST /bids/:id/vendor-pricing/read-mail": "vendor_pricing.edit",
  "POST /bids/:id/vendor-pricing/invites/:inviteId/status": "vendor_pricing.view", "POST /bids/:id/vendor-pricing/invites/:inviteId/quote": "vendor_pricing.edit", "POST /bids/:id/vendor-pricing/invites/:inviteId/deadline": "vendor_pricing.create", "GET /bids/:id/vendor-pricing/invites/:inviteId/link": "vendor_pricing.manage",
  "POST /rate-cards/:id/active": "rate_cards.approve", "GET /rate-cards/:id/compare": "rate_cards.view",
  "GET /procurement/negotiations/bid/:bidId": "bids.view", "POST /procurement/negotiations/bid/:bidId": "bids.edit",
  // ---------------------------------------------------------------- clients, vendors and their papers
  "GET /companies": "own", "GET /companies/:id": "$company.view", "POST /companies/check-duplicates": "own", "POST /companies": "$company.create", "PUT /companies/:id/logo": "$company.edit", "PATCH /companies/:id": "$company.edit", "POST /companies/:id/archive": "$company.delete",
  "GET /companies/:companyId/contacts": "client_contacts.view", "POST /companies/:companyId/contacts": "client_contacts.create", "GET /companies/:companyId/contacts/:id/history": "client_contacts.view", "PATCH /companies/:companyId/contacts/:id": "client_contacts.edit",
  "POST /companies/:companyId/contacts/:id/primary": "client_contacts.manage", "POST /companies/:companyId/contacts/:id/status": "client_contacts.delete", "DELETE /companies/:companyId/contacts/:id": "client_contacts.delete",
  "GET /companies/:id/logo": "$company.view", "POST /companies/:id/logo/fetch": "$company.edit", "POST /companies/:id/logo/site": "$company.edit",
  // Logos beside names, and the overview of one side. "own": the handler shows only the sides a person may open
  "GET /logos/map": "own", "GET /logos/:side": "own", "POST /logos/:side/fetch": "own",
  // What the Console shares with the organisation. "own": the handler answers whoever writes bids, rate cards or lists
  "GET /catalogue": "own", "POST /catalogue/similar": "own", "GET /catalogue/manage": "master_data.edit", "POST /catalogue": "master_data.create", "PATCH /catalogue/:key": "master_data.edit", "DELETE /catalogue/:key": "master_data.delete",
  "GET /companies/:id/documents": "$company.view", "POST /companies/:id/documents/read": "$company.view", "POST /companies/:id/documents": "$company.view", "PATCH /companies/:id/documents/:docId": "$company.view", "POST /companies/:id/documents/:docId/archive": "$company.view",
  // ---------------------------------------------------------------- Client 360 and Vendor 360. "own": the rights depend on the side in the address and on what is asked for, the handlers check them (profile360/facts.ts)
  "GET /partner360/:side/alerts": "own", "POST /partner360/:side/alerts/:id/seen": "own", "GET /partner360/:side/alert-rules": "partner_rules.view", "PUT /partner360/:side/alert-rules": "partner_rules.configure", "GET /partner360/:side/portfolio": "own", "GET /partner360/:side/papers": "own", "GET /partner360/clients/people": "client_contacts.view",
  "GET /partner360/:side/:id": "own", "GET /partner360/:side/:id/analytics": "own", "GET /partner360/:side/:id/records": "own", "GET /partner360/:side/:id/records/export": "own", "GET /partner360/:side/:id/report": "own", "GET /partner360/:side/:id/timeline": "own", "PUT /partner360/:side/:id/cover": "own",
  "GET /partner360/:side/:id/terms": "own", "POST /partner360/:side/:id/terms": "own", "GET /partner360/:side/:id/papers": "own", "POST /partner360/:side/:id/papers": "own", "PATCH /partner360/:side/:id/papers/:paper": "own", "POST /partner360/:side/:id/papers/:paper/version": "own", "POST /partner360/:side/:id/papers/:paper/archive": "own",
  "GET /partner360/vendors/:id/prices": "vendor_rate_history.view", "POST /partner360/vendors/:id/bank/reveal": "vendor_bank.view", "PUT /partner360/vendors/:id/bank": "vendor_bank.edit",
  "GET /master": "own", "GET /master/:list/items": "own", "GET /master/usage/:id": "own", "POST /master/:list": "master_data.create", "PATCH /master/:id": "master_data.edit",
  // ---------------------------------------------------------------- classes of clients and vendors. "own": the feature depends on the side in the address, the handler checks it
  "GET /partners/badges": "own", "GET /partners/:side/list": "own", "GET /partners/:side/choices": "own", "GET /partners/:side/overview": "own", "GET /partners/:side/compare": "own", "GET /partners/:side/:id": "own", "GET /partners/:side/export/columns": "own", "GET /partners/:side/export/file": "own",
  "GET /partners/:side/rules": "partner_rules.view", "POST /partners/:side/rules/preview": "partner_rules.configure", "PUT /partners/:side/rules": "partner_rules.configure", "PUT /partners/:side/:id/class": "partner_classes.edit",
  "GET /partners/evaluations": "vendor_performance.view", "POST /partners/evaluations/:id/decide": "vendor_ratings.approve", "POST /partners/vendors/:id/evaluations": "vendor_ratings.create", "GET /partners/vendors/:id/orders": "vendor_ratings.create",
  "PUT /partners/vendors/:id/adjust": "vendor_ratings.approve", "PUT /partners/vendors/:id/verify": "vendors.edit", "PUT /partners/clients/:id/owner": "client_ownership.manage", "POST /partners/clients/owner": "client_ownership.manage",
  // ---------------------------------------------------------------- archive, permanent deletion and imports: the feature depends on the kind of record, see CHECKED_INSIDE
  "GET /records/archived": "own", "GET /records/archived/counts": "own", "POST /records/preview": "own", "POST /records/archive": "own", "POST /records/restore": "own", "POST /records/delete": "own",
  "GET /imports/kinds": "own", "GET /imports": "own", "GET /imports/runs/:id": "own", "GET /imports/runs/:id/report": "own", "GET /imports/:kind/template": "own", "POST /imports/:kind/check": "own", "POST /imports/:kind/report": "own", "POST /imports/:kind/run": "own",
  // ---------------------------------------------------------------- rate cards, terms, contracts, portal
  "GET /rate-cards/template.xlsx": "rate_cards.view", "POST /rate-cards/service/read": "rate_cards.view", "POST /rate-cards": "rate_cards.create", "POST /rate-cards/:id/duplicate": "rate_cards.create", "POST /rate-cards/:id/rollback": "rate_cards.approve", "POST /rate-cards/:id/override": "rate_cards.edit", "POST /rate-cards/:id/assign": "rate_cards.edit", "POST /rate-cards/import-segments": "rate_cards.import", "GET /rate-cards/:id/segments.xlsx": "rate_cards.export", "GET /rate-cards/:id/export.xlsx": "rate_cards.export",
  "POST /terms": "terms.create", "POST /terms/load-library": "terms.import", "PUT /terms/:id": "terms.edit", "POST /terms/sort": "terms.edit", "PUT /terms/settings": "terms.configure", "POST /terms/try": "terms.view",
  "POST /terms/templates": "terms.create", "PUT /terms/templates/:id": "terms.edit", "POST /terms/rules": "terms.create", "PUT /terms/rules/:id": "terms.edit",
  "POST /terms/items/:kind/:id/ask": "terms.edit", "POST /terms/items/:kind/:id/approve": "terms.approve", "POST /terms/items/:kind/:id/reject": "terms.approve", "POST /terms/items/:kind/:id/active": "terms.approve", "POST /terms/items/:kind/:id/duplicate": "terms.create", "POST /terms/items/:kind/:id/archive": "terms.delete",
  "POST /terms/bids/:id/exceptions": "bids.edit", "POST /terms/exceptions/:id/decide": "terms.approve", "POST /terms/exceptions/:id/withdraw": "bids.edit",
  "POST /contracts": "contracts.create", "POST /contracts/:id/:step": "contracts.approve",
  "POST /portal/links": "client_portal.create", "POST /portal/links/:id/revoke": "client_portal.delete",
  // ---------------------------------------------------------------- reports, mail, templates
  "POST /reports/run": "reports.view", "POST /reports/exports": "reports.export", "GET /reports/exports": "reports.view", "GET /reports/exports/:id": "reports.view", "GET /reports/exports/:id/download": "reports.export", "POST /reports/saved": "reports.create", "PATCH /reports/saved/:id/favorite": "reports.view",
  "GET /reports/recipients": "reports.view", "GET /reports/schedules": "reports.view", "POST /reports/schedules": "reports.manage", "PATCH /reports/schedules/:id": "reports.manage", "DELETE /reports/schedules/:id": "reports.manage",
  "POST /templates": "templates.create", "POST /templates/duplicate": "templates.create", "POST /templates/:id/submit": "templates.edit", "POST /templates/:id/rollback": "templates.edit", "POST /templates/:id/favorite": "templates.view", "POST /templates/:id/default": "templates.edit", "POST /templates/preview": "templates.view", "POST /templates/assets": "templates.edit",
  "POST /mailer/quotation/:bidId/preview": "mailer.view", "GET /mailer/quotation/:bidId/draft": "mailer.view", "PUT /mailer/quotation/:bidId/draft": "mailer.manage", "POST /mailer/quotation/:bidId/send": "mailer.manage", "POST /mailer/suppressions": "mailer.configure", "DELETE /mailer/suppressions/:id": "mailer.configure",
  "POST /schedule/:id/send-now": "scheduling.manage", "PUT /schedule/rules": "scheduling.configure", "POST /schedule/bulk": "scheduling.manage",
  "POST /followups/preview": "follow_ups.view", "POST /followups": "follow_ups.create", "PATCH /followups/:id": "follow_ups.edit", "POST /followups/opportunities": "follow_ups.view", "POST /followups/bulk": "follow_ups.create", "POST /followups/consolidated": "follow_ups.create", "POST /followups/classify": "follow_ups.view",
  "PATCH /mail/messages/:id": "smtp.view", "PUT /follow-up-center/policy": "own", "DELETE /follow-up-center/policy/:version": "follow_up_policy.edit", "PATCH /follow-up-center/items/:id": "own", "POST /follow-up-center/templates": "own", "PUT /follow-up-center/templates/:id": "own", "DELETE /follow-up-center/templates/:id": "follow_up_templates.delete",
  "POST /conversations": "bids.edit", "PUT /bids/:id/conversation": "bids.edit",
  "POST /mail/messages": "smtp.create", "POST /mail/send": "smtp.create", "POST /mail/messages/:id/duplicate": "smtp.create", "POST /mail/preview": "smtp.view", "PUT /mail/settings": "smtp.view", "POST /mail/templates": "smtp.create",
  "POST /smtp/configs": "smtp.manage", "PUT /smtp/configs/:id": "smtp.manage", "DELETE /smtp/configs/:id": "smtp.manage", "POST /smtp/configs/:id/activate": "smtp.manage", "POST /smtp/configs/:id/deactivate": "smtp.manage", "POST /smtp/configs/:id/default": "smtp.manage", "POST /smtp/configs/:id/test": "smtp.manage", "POST /smtp/configs/:id/test-email": "smtp.manage", "POST /smtp/configs/:id/disconnect": "smtp.manage", "POST /smtp/configs/:id/events-url": "smtp.manage", "PUT /smtp/configs/:id/oauth": "smtp.manage", "POST /smtp/configs/:id/oauth/start": "smtp.manage",
  "PUT /smtp": "smtp.configure", "PUT /smtp/policy": "smtp.configure", "PUT /smtp/policy/users/:userId": "smtp.configure", "PUT /smtp/policy/workspaces/:workspaceId": "smtp.configure", "POST /smtp/test-connection": "smtp.configure", "POST /smtp/test-email": "smtp.configure", "PUT /smtp/oauth": "smtp.configure", "POST /smtp/oauth/start": "smtp.configure", "POST /smtp/disconnect": "smtp.configure",
  "GET /inbox": "smtp.view", "PUT /inbox": "smtp.configure", "POST /inbox/test": "smtp.configure", "POST /inbox/poll": "smtp.configure", "POST /inbox/disconnect": "smtp.configure", "POST /inbox/messages/:id/assign": "smtp.configure", "POST /inbox/messages/:id/ignore": "smtp.configure",
  // ---------------------------------------------------------------- design studio
  "PUT /design/settings": "design_studio.configure", "POST /design/themes": "design_studio.view", "PUT /design/themes/:id": "design_studio.view", "DELETE /design/themes/:id": "design_studio.view", "POST /design/themes/apply": "design_studio.view", "POST /design/themes/reset": "design_studio.view",
  "POST /design/events": "design_studio.configure", "PUT /design/events/:id": "design_studio.configure", "POST /design/events/bulk": "design_studio.configure", "DELETE /design/events/:id": "design_studio.configure", "POST /design/events/:id/activate": "design_studio.configure", "POST /design/events/normal": "design_studio.configure",
  "POST /design/schedules": "design_studio.configure", "PUT /design/schedules/:id": "design_studio.configure", "DELETE /design/schedules/:id": "design_studio.configure",
  "POST /design/components": "design_studio.create", "PUT /design/signature": "design_studio.view", "POST /design/history/:id/restore": "design_studio.edit",
  "POST /design/automations": "design_studio.configure", "PUT /design/automations/:id": "design_studio.configure", "DELETE /design/automations/:id": "design_studio.configure",
  "POST /design/documents": "design_studio.create", "POST /design/documents/:id/favorite": "design_studio.view", "POST /design/documents/:id/duplicate": "design_studio.create", "POST /design/documents/preview": "design_studio.view", "POST /design/documents/file": "design_studio.export",
  "POST /design/emails": "design_studio.create", "POST /design/emails/:id/favorite": "design_studio.view", "POST /design/emails/:id/duplicate": "design_studio.create", "POST /design/emails/:id/test": "design_studio.view",
  "GET /design/look": "own",
  // ---------------------------------------------------------------- chat, support, notifications
  "GET /chat/policy": "own", "PUT /chat/policy": "own", "GET /chat/archive/count": "own", "GET /chat/archive": "own",
  "GET /support/chat": "own", "GET /support/chat/candidates": "own", "POST /support/chat/people": "own", "DELETE /support/chat/people/:id": "own", "GET /support/archive": "own",
  "GET /notifications": "own", "GET /notifications/unread-count": "own", "POST /notifications/:id/read": "own", "POST /notifications/read": "own",
  // ---------------------------------------------------------------- integrations and onboarding
  "GET /integrations": "own", "GET /integrations/:provider": "$provider.view", "PUT /integrations/:provider": "$provider.configure", "POST /integrations/:provider/webhook-secret": "$provider.configure", "PUT /integrations/:provider/webhook-secret": "$provider.configure", "POST /integrations/:provider/test": "$provider.configure", "POST /integrations/:provider/disconnect": "$provider.configure", "GET /integrations/:provider/logs": "$provider.view",
  // Overview, logs and ownership show only the applications a person may see; keys are for Super Admins only (@SuperOnly)
  "GET /integration-hub/overview": "own", "GET /integration-hub/ownership": "own", "GET /integration-hub/logs": "own", "GET /integration-hub/logs/export": "own", "GET /integration-hub/logs/:id": "own", "POST /integration-hub/logs/:id/retry": "own", "GET /integration-hub/bid-source/:rfqId": "rfqs.view",
  "GET /integration-hub/connection/:provider": "$provider.view", "PUT /integration-hub/connection/:provider/events": "$provider.configure", "GET /integration-hub/requests": "sampforce.view", "GET /integration-hub/requests/:id": "sampforce.view", "POST /integration-hub/requests/transfer": "sampforce.manage", "POST /integration-hub/requests/:id/:what": "sampforce.manage", "GET /integration-hub/mapping/:kind": "sampforce.configure", "PUT /integration-hub/mapping/:kind": "sampforce.configure", "POST /integration-hub/mapping/:kind/preview": "sampforce.configure", "GET /integration-hub/handover": "samptrek.view",
  "GET /integration-hub/keys": "api_access.view", "POST /integration-hub/keys": "api_access.create", "PATCH /integration-hub/keys/:id": "api_access.edit", "DELETE /integration-hub/keys/:id": "api_access.delete",
  "POST /integrations/logs/:id/retry": "own", "POST /integrations/sampforce/sync": "sampforce.import", "POST /integrations/sampforce/push": "sampforce.manage", "POST /integrations/samptrek/push/:bidId": "samptrek.manage",
  "POST /integrations/sampconnect/open": "sampconnect.view", "GET /integrations/sampconnect/directory": "sampconnect.view", "POST /integrations/sampconnect/directory/open": "sampconnect.view", "GET /integrations/sampconnect/people": "sampconnect.view", "POST /integrations/sampconnect/sync-users": "sampconnect.configure", "PUT /integrations/sampconnect/private-chats": "sampconnect.configure",
  "GET /sampconnect/chat/status": "own", "POST /sampconnect/chat/launch": "own", "GET /sampconnect/access": "users.view", "PUT /sampconnect/access": "users.manage",
  "GET /onboarding/access": "own", "GET /onboarding/definitions": "own", "GET /onboarding/submissions/:id": "own", "POST /onboarding/submissions": "own", "PUT /onboarding/submissions/:id": "own",
  "GET /onboarding/forms": "onboarding_connections.view", "PUT /onboarding/forms/:kind": "onboarding_connections.configure", "POST /onboarding/forms/:kind/rotate-link": "onboarding_connections.configure", "POST /onboarding/forms/:kind/secret": "onboarding_connections.configure",
  "GET /onboarding/:side/options": "$side.view", "GET /onboarding/:side/dashboard": "$side.view", "GET /onboarding/:side/submissions": "$side.view", "GET /onboarding/:side/export": "$side.export", "POST /onboarding/:side/submissions": "$side.create", "GET /onboarding/:side/submissions/:id": "$side.view", "PUT /onboarding/:side/submissions/:id/fields": "$side.edit", "PATCH /onboarding/:side/submissions/:id": "$side.edit", "POST /onboarding/:side/submissions/:id/notes": "$side.edit",
  "GET /onboarding/:side/documents": "$side.view", "POST /onboarding/:side/submissions/:id/documents": "$side.edit", "PATCH /onboarding/:side/documents/:docId": "$side.edit", "GET /onboarding/:side/documents/:docId/file": "$side.view", "GET /onboarding/:side/submissions/:id/workbook": "$side.export", "POST /onboarding/:side/submissions/:id/merge": "$side.approve", "GET /onboarding/:side/submissions/:id/add-preview": "$side.approve", "POST /onboarding/:side/submissions/:id/add": "$side.approve",
  "GET /onboarding/:side/connections": "onboarding_connections.view", "POST /onboarding/:side/connections": "onboarding_connections.create", "POST /onboarding/:side/connections/:id/browser": "onboarding_connections.edit", "POST /onboarding/:side/connections/:id/preview": "onboarding_connections.view", "PATCH /onboarding/:side/connections/:id": "onboarding_connections.edit", "POST /onboarding/:side/connections/:id/rotate-secret": "onboarding_connections.edit", "DELETE /onboarding/:side/connections/:id": "onboarding_connections.delete", "POST /onboarding/:side/connections/:id/test": "onboarding_connections.edit", "POST /onboarding/:side/connections/:id/pull": "onboarding_connections.import", "POST /onboarding/:side/import": "onboarding_connections.import", "GET /onboarding/:side/logs": "onboarding_connections.view", "POST /onboarding/:side/logs/:id/retry": "onboarding_connections.edit",
  // ---------------------------------------------------------------- automation, system, settings
  "GET /fx/rates": "own", "PUT /fx/rates": "bids.configure", "DELETE /fx/rates/:id": "bids.configure", "POST /fx/import-ecb": "bids.configure",
  "GET /escalations": "notifications.view", "POST /escalations": "notifications.configure", "PUT /escalations/:id": "notifications.configure", "DELETE /escalations/:id": "notifications.configure", "POST /escalations/run": "notifications.configure", "POST /workflows": "workflows.create", "POST /workflows/:id/test": "workflows.edit", "POST /workflows/runs/:runId/retry": "workflows.edit",
  "POST /archive/run": "log_archive.manage", "GET /archive/:id/download": "log_archive.export", "POST /archive/bulk-download": "log_archive.export", "PUT /archive/settings": "log_archive.configure", "POST /archive/action": "log_archive.delete", "POST /archive/purge": "log_archive.delete", "POST /storage/cleanup": "storage.delete",
  "GET /company": "company_setup.view", "PUT /company/profile": "company_setup.edit", "PUT /company/cover": "company_setup.edit", "POST /company/offices": "company_setup.edit", "PATCH /company/offices/:id": "company_setup.edit", "POST /company/offices/:id/remove": "company_setup.edit",
  "POST /company/files": "company_setup.edit", "POST /company/files/:id/remove": "company_setup.edit", "GET /company/payments/:id/:paper": "company_setup.configure", "PUT /company/regional": "company_setup.configure", "PUT /company/preferences": "company_setup.configure", "PUT /company/setup": "company_setup.configure", "GET /company/history": "company_setup.configure", "POST /company/request": "company_setup.configure",
  "GET /org/settings": "own", "PUT /org/settings": "branding.edit", "PUT /org/logo": "branding.edit",
  // ---------------------------------------------------------------- people and access
  "PUT /org/role-access/:level": "users.configure", "POST /org/role-access/:level/plan": "users.configure", "POST /org/teams": "users.configure", "PATCH /org/teams/:id": "users.configure", "POST /org/teams/:id/archive": "users.configure",
  "POST /org/users": "users.create", "PATCH /org/users/:id": "users.edit", "PUT /org/users/:id/role": "users.manage", "PUT /org/users/:id/access": "users.manage", "POST /org/users/access": "users.manage", "POST /org/users/:id/status": "users.delete", "POST /org/users/:id/archive": "users.delete",
  "POST /org/users/:id/reset-password": "users.edit", "POST /org/users/:id/revoke-sessions": "users.edit", "POST /org/users/:id/unlock": "users.edit", "POST /org/users/:id/invitation/resend": "users.create", "POST /org/users/:id/invitation/revoke": "users.create",
  "POST /org/invitations": "users.create", "POST /org/invitations/:id/revoke": "users.create", "GET /org/registration-fields": "users.view", "PUT /org/registration-fields": "users.configure", "POST /org/ownership/transfer": "own",
  "GET /org/access/export": "users.export", "POST /org/access/plan": "users.view", "POST /org/access/apply": "users.view",
  "PUT /org/access/people/:id/manager": "users.manage", "POST /org/access/people/:id/manager/plan": "users.manage", "POST /org/access/history/:id/restore": "users.manage", "POST /org/access/sessions/:id/end": "users.edit", "POST /org/access/requests/:id/decide": "users.manage",
  "POST /org/access/templates": "users.configure", "PUT /org/access/templates/:id": "users.configure", "DELETE /org/access/templates/:id": "users.configure",
  // ---------------------------------------------------------------- Revenue & Performance Hub
  "GET /performance/owners": "rfqs.view", "POST /performance/owners": "rp_owners.create", "PATCH /performance/owners/:id": "rp_owners.edit", "PUT /performance/owners/:id/photo": "rp_owners.edit", "POST /performance/owners/:id/status": "rp_owners.manage",
  "PUT /performance/sampforce/accounts/:id": "rp_owners.edit", "GET /performance/sampforce/accounts/:id/waiting": "rp_ownership.manage", "POST /performance/sampforce/accounts/:id/assign": "rp_ownership.manage", "POST /performance/sampforce/moves/:id/keep": "rp_ownership.manage",
  "POST /performance/ownership": "rp_ownership.manage", "POST /performance/revenue": "rp_revenue.create", "POST /performance/revenue/:id/void": "rp_revenue.delete",
  "GET /performance/records/export": "rp_export.export rp_export_money.export", "GET /performance/reports/:key/export": "rp_export.export rp_export_money.export",
  "POST /performance/commissions/rules": "rp_commissions.configure", "POST /performance/commissions/rules/:id/end": "rp_commissions.configure", "POST /performance/commissions/prepare": "rp_commissions.manage", "POST /performance/commissions/:id/pay": "rp_commissions.manage", "POST /performance/commissions/:id/decide": "rp_commissions.approve",
  "POST /performance/incentives/programs": "rp_incentives.create", "PUT /performance/incentives/programs/:id": "rp_incentives.edit", "POST /performance/incentives/run": "rp_incentives.create", "POST /performance/incentives": "rp_incentives.create", "POST /performance/incentives/:id/decide": "rp_incentives.approve",
  "POST /performance/targets": "rp_targets.create", "PATCH /performance/targets/:id": "rp_targets.edit", "POST /performance/targets/:id/withdraw": "rp_targets.delete",
  "POST /performance/periods": "rp_ranking.manage", "POST /performance/recognition": "rp_ranking.manage", "POST /performance/recognition/:id/revoke": "rp_ranking.manage", "GET /performance/rules": "rp_ranking.configure", "PUT /performance/rules": "rp_ranking.configure", "POST /performance/rules/formula": "rp_ranking.configure", "POST /performance/rules/preview": "rp_ranking.configure", "POST /performance/badges": "rp_ranking.configure", "PUT /performance/badges/:id": "rp_ranking.configure", "DELETE /performance/badges/:id": "rp_ranking.configure",
  // ---------------------------------------------------------------- External Workspace Management. $space: client_workspaces or vendor_workspaces, by the side in the address; the handler checks it too
  "GET /external/overview": "own", "GET /external/:side/workspaces": "$space.view", "GET /external/:side/export": "$space.export", "GET /external/:side/choices": "$space.create", "POST /external/:side/workspaces": "$space.create", "GET /external/:side/workspaces/:id": "$space.view", "PUT /external/:side/workspaces/:id": "$space.edit",
  "POST /external/:side/workspaces/:id/status": "$space.manage", "POST /external/:side/workspaces/:id/revoke": "$space.delete", "GET /external/:side/workspaces/:id/records": "$space.view", "GET /external/:side/workspaces/:id/activity": "$space.view", "GET /external/:side/workspaces/:id/logins": "$space.manage", "DELETE /external/:side/workspaces/:id/sessions/:session": "$space.manage",
  "GET /external/:side/workspaces/:id/messages": "external_messages.view $space.view", "POST /external/:side/workspaces/:id/messages": "external_messages.create $space.view", "POST /external/:side/workspaces/:id/people": "$space.manage", "PUT /external/:side/people/:id": "$space.manage", "POST /external/:side/people/:id/:action": "$space.manage",
  "GET /external/releases": "external_release.view", "GET /external/releases/:id": "external_release.view", "POST /external/releases/:id/approve": "external_release.approve", "POST /external/releases/:id/return": "external_release.approve", "GET /external/bids/:id": "external_release.view", "POST /external/bids/:id/release": "external_release.create",
  "GET /external/requests/:id": "vendor_workspaces.view", "POST /external/requests/:id/send": "external_release.create vendor_workspaces.view", "POST /external/invites/:id/award": "vendor_compare.approve vendor_workspaces.view", "POST /external/awards/:id/withdraw": "vendor_compare.approve vendor_workspaces.view",
  // ---------------------------------------------------------------- open to every signed-in person
  "GET /access/mine": "own", "POST /access/requests": "own", "POST /access/requests/:id/cancel": "own",
  "PUT /auth/username": "own", "GET /auth/me": "own", "POST /auth/mfa/verify": "own", "POST /auth/change-password": "own", "POST /auth/logout": "own", "POST /auth/mfa/setup": "own", "POST /auth/mfa/confirm": "own", "POST /auth/mfa/disable": "own", "GET /auth/sessions": "own", "GET /auth/sso/sampguard/link": "own", "POST /auth/sso/sampguard/link": "own", "DELETE /auth/sso/sampguard/link": "own", "DELETE /auth/sessions/:id": "own", "GET /auth/appearance-policy": "own", "PUT /auth/preferences": "own", "PUT /auth/preferences/menu": "own", "PUT /auth/preferences/welcome": "welcome_experience.configure", "GET /auth/welcome/media/:id": "own",
  "POST /files": "own", "GET /files/:id": "own", "GET /meta/reference": "own", "GET /meta/help": "own", "GET /events": "own",
  // ---------------------------------------------------------------- employee work status: WorkService.employees decides about people
  "POST /work/absences": "work_status.view", "DELETE /work/absences/:id": "work_status.view", "POST /work/alerts/:id/seen": "work_status.view", "POST /work/targets": "work_status.manage", "DELETE /work/targets/:id": "work_status.manage",
  "PUT /work/settings": "work_status.configure", "GET /work/report/export": "work_status.export",
  // ---------------------------------------------------------------- employee productivity and performance: ProductivityService.people and .deal decide about people and bids
  "POST /productivity/bids/:id/duties": "rfq_assignment.manage", "POST /productivity/duties/:id/end": "rfq_assignment.manage", "POST /productivity/duties/:id/done": "emp_contribution.view",
  "POST /productivity/delays": "emp_perf.view", "GET /productivity/me/export": "emp_perf.view",
  "PUT /productivity/alerts/settings": "emp_alerts.configure", "POST /productivity/appraisals": "emp_appraisals.create", "PUT /productivity/appraisals/:id/self": "emp_appraisals.view", "POST /productivity/appraisals/:id/answer": "emp_appraisals.view", "POST /productivity/appraisals/:id/skip-self": "emp_appraisals.manage", "PUT /productivity/appraisals/:id/review": "emp_appraisals.manage", "POST /productivity/appraisals/:id/close": "emp_appraisals.manage",
  "POST /productivity/appraisals/:id/cancel": "emp_appraisals.manage", "PUT /productivity/appraisals/:id/reviewer": "emp_appraisals.manage", "POST /productivity/appraisals/:id/notes": "emp_appraisals.manage", "POST /productivity/people/:id/notes": "emp_appraisals.manage", "POST /productivity/appraisals/:id/confidential": "emp_confidential.create", "POST /productivity/delays/:id/decide": "emp_perf.manage",
  // Fields the Console Admin added. The handler checks the record itself
  "GET /extra-fields/:kind/:id": "own",
  // ---------------------------------------------------------------- Feedback Centre: people reach their own submissions only, the handlers check it
  "POST /feedback": "feedback.create", "POST /feedback/files": "feedback.view", "POST /feedback/:id/withdraw": "feedback.delete",
  "POST /feedback-desk/items/:id/assign": "feedback_manage.manage", "POST /feedback-desk/items/:id/messages": "feedback_manage.create", "POST /feedback-desk/items/:id/files": "feedback_manage.create", "POST /feedback-desk/items/:id/restore": "feedback_manage.delete",
  "GET /calculator": "own", "PUT /calculator/settings": "own", "POST /calculator/history": "own", "DELETE /calculator/history": "own", "DELETE /calculator/history/:id": "own",
  // A note is its owner's; who else may read or change it is decided inside, note by note
  "GET /notes": "own", "PUT /notes/:id": "own", "DELETE /notes/:id": "own",
  "GET /notes/overview": "own", "GET /notes/people": "own", "GET /notes/records": "own", "GET /notes/reminders": "own", "PUT /notes/reminders/:reminderId": "own",
  "DELETE /notes/reminders/:reminderId": "own", "PUT /notes/order": "own", "POST /notes/bulk": "own", "POST /notes/purge": "own", "POST /notes/folders": "own",
  "PUT /notes/folders/order": "own", "PUT /notes/folders/:folderId": "own", "DELETE /notes/folders/:folderId": "own", "GET /notes/:id": "own", "PATCH /notes/:id": "own",
  "POST /notes/:id/duplicate": "own", "GET /notes/:id/versions": "own", "GET /notes/:id/versions/:versionId": "own", "POST /notes/:id/versions/:versionId/restore": "own", "GET /notes/:id/activity": "own",
  "PUT /notes/:id/shares/:userId": "own", "DELETE /notes/:id/shares/:userId": "own", "POST /notes/:id/links": "own", "DELETE /notes/:id/links/:linkId": "own", "POST /notes/:id/reminders": "own",
  "POST /notes/:id/files": "own", "GET /notes/:id/files/:fileId": "own", "DELETE /notes/:id/files/:fileId": "own",
  // Capture & Record: every address belongs to the signed-in person's own captures; a link of a colleague is checked in the handler
  "GET /captures": "own", "GET /captures/overview": "own", "PUT /captures/settings": "own", "POST /captures": "own", "PUT /captures/:id/parts/:n": "own", "POST /captures/:id/complete": "own", "GET /captures/:id": "own", "PATCH /captures/:id": "own", "DELETE /captures/:id": "own", "POST /captures/remove": "own",
  "GET /captures/:id/content": "own", "GET /captures/:id/thumb": "own", "POST /captures/folders": "own", "PUT /captures/folders/:folderId": "own", "DELETE /captures/folders/:folderId": "own",
  "GET /captures/links": "own", "POST /captures/links": "own", "PATCH /captures/links/:linkId": "own", "DELETE /captures/links/:linkId": "own", "POST /captures/shared/:token/open": "own", "GET /captures/shared/:token/content/:id": "own",
  // Own status and profile. Who may see a colleague is decided in the handler, line by line.
  "GET /team-status": "team_status.view", "PUT /team-status/settings": "own",
  "POST /presence/beat": "own", "POST /presence/leave": "own", "GET /presence/me": "own", "PUT /presence/me": "own",
  "GET /profile": "own", "PUT /profile": "own", "PUT /profile/picture/:kind": "own", "DELETE /profile/picture/:kind": "own", "GET /profile/picture/:id": "own",
  "POST /profile/certificates": "own", "GET /profile/certificates/:id": "own", "POST /profile/email/start": "own", "POST /profile/email/confirm": "own", "PUT /profile/phone": "own",
  "GET /profile/faces": "own", "GET /profile/people/:id": "own",
  "GET /subscription": "own", "POST /subscription/request": "own", "POST /subscription/ask": "own",
};

/** Actions that a handler checks itself, because one address serves many kinds: archive and deletion (records/kinds.ts) and imports (imports/imports.service.ts). */
export const CHECKED_INSIDE: string[] = [...new Set([...Object.values(RECORD_ACTIONS).flat(), "permanent_delete.delete", /* the pricing methods of a bid, see costing/ */ "rate_card_pricing.edit", "vendor_pricing.import", "vendor_compare.approve", "bid_markup.edit", "client_import.import", "vendor_import.import", "bid_import.import", "master_import.import", "client_export.export", "vendor_export.export", "client_terms.edit", "vendor_terms.edit", ...["client_documents", "vendor_documents"].flatMap((f) => ["create", "edit", "delete"].map((x) => `${f}.${x}`)),
  // Follow-Up Center: which right a change needs depends on what is changed
  "follow_up_policy.create", "follow_up_policy.configure", "follow_up_policy.edit", "follow_up_templates.create", "follow_up_templates.edit", "follow_up_templates.approve", "follow_up_control.manage", "follow_up_control.edit", "follow_up_control.approve", "follow_up_control.configure",
  // Taking the terms off a mail and allowing terms other than the rules: decided where a mail is sent
  "terms.manage"])];

/**
 * Addresses that belong to a feature as a whole, beside the rule above: when the person does not have the feature, the address
 * is closed to everyone, Super Admins included. The first match counts; null: open although a wider line would close it.
 */
const PART_OF: [RegExp, string | null][] = [
  [/ \/calculator(\/|$)/, "quick_calc"], [/^PUT \/notes\/:id\/shares\/|^GET \/notes\/people$/, "notes_share"], [/^(GET|POST) \/notes\/:id\/files/, "notes_files"], [/ \/notes(\/|$)/, "quick_notes"], [/ \/captures\/(links|shared)(\/|$)/, "capture_share"], [/ \/captures(\/|$)/, "capture"], [/^POST \/feedback\/files$/, "feedback_files"], [/ \/logos(\/|$)/, "company_logos"], [/^POST \/companies\/:id\/logo\/(fetch|site)$/, "company_logos"],
  [/ \/vendor-quotes\/:id\/links(\/|$)/, "vendor_links"],
  // Bids convert with the stored rates, whoever may look after them
  [/^GET \/fx\/rates$/, null], [/ \/fx(\/|$)/, "currency_rates"], [/ \/inbox(\/|$)/, "mail_inbox"], [/ \/integration-hub\/keys(\/|$)/, "api_access"],
];
export const partOf = (method: string, path: string): string | null => PART_OF.find(([re]) => re.test(`${method} ${path}`))?.[1] ?? null;

export interface RouteRule { key: string; action: AccessAction; optional?: boolean }

/** The action behind an address that explains itself. */
export function derive(method: string, path: string): AccessAction {
  if (method === "GET") return /(^|\/)(export|download)$|\.xlsx$/.test(path) ? "export" : "view";
  if (method === "DELETE") return "delete";
  if (/\/archive$/.test(path)) return "delete";
  if (/\/(approve|return|decide)$/.test(path)) return "approve";
  if (/\/import$/.test(path)) return "import";
  return "edit";
}

/** The rules of an address, "own", or null when nobody has said what it is. */
export function routeRules(method: string, path: string, feature?: string): RouteRule[] | "own" | null {
  const listed = ROUTE_ACCESS[`${method} ${path}`];
  if (listed === "own") return "own";
  if (listed) return listed.split(" ").map((x, i) => { const [key, action] = x.split("."); return { key, action: action as AccessAction, ...(i ? { optional: true } : {}) }; });
  return feature ? [{ key: feature, action: derive(method, path) }] : null;
}

/** What a refused person reads. */
const VERB: Record<AccessAction, string> = { view: "open", create: "add", edit: "change", delete: "archive or delete", approve: "approve or decide", export: "download", import: "import", manage: "steer or send", configure: "configure" };
export const refusal = (feature: string, a: AccessAction) => `Your access to ${feature} does not let you ${VERB[a]} here. Ask your administrator, or request it under My access.`;
