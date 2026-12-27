-- Takes the pricing methods out again. Prices of bids stay. The costing versions, the rules of rate cards and the added details of vendor quotations are deleted.
DROP TABLE IF EXISTS "CostingVersion";
ALTER TABLE "CostSheet" DROP COLUMN IF EXISTS "method", DROP COLUMN IF EXISTS "plans";
ALTER TABLE "RateCard" DROP COLUMN IF EXISTS "basis", DROP COLUMN IF EXISTS "match", DROP COLUMN IF EXISTS "rules", DROP COLUMN IF EXISTS "priority", DROP COLUMN IF EXISTS "active";
ALTER TABLE "VendorInvite" DROP COLUMN IF EXISTS "mailId", DROP COLUMN IF EXISTS "cancelledAt";
ALTER TABLE "VendorQuote" DROP COLUMN IF EXISTS "reference", DROP COLUMN IF EXISTS "items", DROP COLUMN IF EXISTS "taxPercent", DROP COLUMN IF EXISTS "taxIncluded", DROP COLUMN IF EXISTS "deliveryTimeline", DROP COLUMN IF EXISTS "channel";
ALTER TABLE "NegotiationEntry" DROP COLUMN IF EXISTS "attachmentIds", DROP COLUMN IF EXISTS "messageId";
UPDATE "Plan" SET "features" = array_remove(array_remove(array_remove(array_remove("features", 'rate_card_pricing'), 'vendor_pricing'), 'vendor_compare'), 'bid_markup');
UPDATE "Tenant" SET "extraFeatures" = array_remove(array_remove(array_remove(array_remove("extraFeatures", 'rate_card_pricing'), 'vendor_pricing'), 'vendor_compare'), 'bid_markup'), "removedFeatures" = array_remove(array_remove(array_remove(array_remove("removedFeatures", 'rate_card_pricing'), 'vendor_pricing'), 'vendor_compare'), 'bid_markup'), "featureLimits" = "featureLimits" - ARRAY['rate_card_pricing','vendor_pricing','vendor_compare','bid_markup'];
UPDATE "User" SET "access" = "access" - ARRAY['rate_card_pricing','vendor_pricing','vendor_compare','bid_markup'] WHERE jsonb_typeof("access") = 'object';
UPDATE "AccessTemplate" SET "access" = "access" - ARRAY['rate_card_pricing','vendor_pricing','vendor_compare','bid_markup'] WHERE jsonb_typeof("access") = 'object';
UPDATE "Tenant" t SET "roleAccess" = (SELECT jsonb_object_agg(l.key, l.value - ARRAY['rate_card_pricing','vendor_pricing','vendor_compare','bid_markup']) FROM jsonb_each(t."roleAccess") AS l(key, value))
WHERE jsonb_typeof("roleAccess") = 'object' AND "roleAccess" <> '{}'::jsonb AND NOT EXISTS (SELECT 1 FROM jsonb_each(t."roleAccess") AS x(key, value) WHERE jsonb_typeof(x.value) <> 'object');
DELETE FROM "Feature" WHERE "key" = ANY(ARRAY['rate_card_pricing','vendor_pricing','vendor_compare','bid_markup']);
DELETE FROM "_prisma_migrations" WHERE migration_name = '20261229090000_bid_costing';
