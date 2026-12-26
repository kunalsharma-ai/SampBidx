-- Predefined Master Data lists, and the client and contact details that use them. The entries are added per organisation when its lists are next opened.
ALTER TABLE "Tenant" ADD COLUMN "masterListsVersion" INTEGER NOT NULL DEFAULT 0;
ALTER TABLE "Company" ADD COLUMN "entityType" TEXT, ADD COLUMN "companySize" TEXT, ADD COLUMN "state" TEXT, ADD COLUMN "city" TEXT, ADD COLUMN "timeZone" TEXT;
ALTER TABLE "Contact" ADD COLUMN "department" TEXT;

-- States and cities of all countries, shared by every organisation. The API fills the table from assets/master/places.tsv.gz.
CREATE TABLE "Place" (
    "id" TEXT NOT NULL,
    "list" TEXT NOT NULL,
    "country" TEXT NOT NULL,
    "state" TEXT NOT NULL DEFAULT '',
    "name" TEXT NOT NULL,
    "search" TEXT NOT NULL,
    "timeZone" TEXT NOT NULL,
    "population" INTEGER NOT NULL DEFAULT 0,
    CONSTRAINT "Place_pkey" PRIMARY KEY ("id")
);
CREATE INDEX "Place_list_country_idx" ON "Place"("list", "country");
