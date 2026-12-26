-- Takes the catalogue out again. Bids keep their countries, prices and names of services; the choice of industry and services, the fields filled in for it, the catalogue itself and the sharing with clients are deleted. Entries of Master Data that the Console added stay as entries of each organisation.
DROP INDEX IF EXISTS "Bid_tenantId_industryKey_idx";
ALTER TABLE "Bid" DROP COLUMN IF EXISTS "industryKey", DROP COLUMN IF EXISTS "productKeys", DROP COLUMN IF EXISTS "serviceKeys", DROP COLUMN IF EXISTS "scope";
DROP TABLE IF EXISTS "CatalogueAccess", "CataloguePolicy", "CatalogueState", "CatalogueEntry", "MasterGlobal";
