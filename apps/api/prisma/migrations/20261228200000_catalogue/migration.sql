-- The global catalogue of the Console, what each client gets of it, and the choice made on every bid. Existing bids are market research bids. The start entries are added by the program (assets/catalogue).
-- AlterTable
ALTER TABLE "Bid" ADD COLUMN     "industryKey" TEXT NOT NULL DEFAULT 'market-research',
ADD COLUMN     "productKeys" TEXT[] DEFAULT ARRAY[]::TEXT[],
ADD COLUMN     "scope" JSONB,
ADD COLUMN     "serviceKeys" TEXT[] DEFAULT ARRAY[]::TEXT[];

-- CreateTable
CREATE TABLE "CatalogueEntry" (
    "id" TEXT NOT NULL,
    "kind" TEXT NOT NULL,
    "key" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "description" TEXT,
    "industryKeys" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "categoryKey" TEXT,
    "parentKey" TEXT,
    "serviceKeys" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "productKeys" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "data" JSONB NOT NULL DEFAULT '{}',
    "sort" INTEGER NOT NULL DEFAULT 0,
    "active" BOOLEAN NOT NULL DEFAULT true,
    "locked" BOOLEAN NOT NULL DEFAULT false,
    "ownerTenantId" TEXT,
    "origin" TEXT NOT NULL DEFAULT 'CONSOLE',
    "version" INTEGER NOT NULL DEFAULT 1,
    "createdById" TEXT,
    "updatedById" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "CatalogueEntry_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "CatalogueAccess" (
    "tenantId" TEXT NOT NULL,
    "entryKey" TEXT NOT NULL,
    "on" BOOLEAN,
    "clientOff" BOOLEAN NOT NULL DEFAULT false,
    "data" JSONB NOT NULL DEFAULT '{}',
    "updatedById" TEXT,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "CatalogueAccess_pkey" PRIMARY KEY ("tenantId","entryKey")
);

-- CreateTable
CREATE TABLE "CataloguePolicy" (
    "tenantId" TEXT NOT NULL,
    "mayAddServices" BOOLEAN NOT NULL DEFAULT true,
    "hiddenLists" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "lockedLists" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "hiddenValues" JSONB NOT NULL DEFAULT '{}',
    "updatedById" TEXT,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "CataloguePolicy_pkey" PRIMARY KEY ("tenantId")
);

-- CreateTable
CREATE TABLE "CatalogueState" (
    "id" INTEGER NOT NULL DEFAULT 1,
    "edition" INTEGER NOT NULL DEFAULT 0,
    "defaults" JSONB NOT NULL DEFAULT '{}',

    CONSTRAINT "CatalogueState_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "MasterGlobal" (
    "id" TEXT NOT NULL,
    "list" TEXT NOT NULL,
    "value" TEXT NOT NULL,
    "valueKey" TEXT NOT NULL,
    "note" TEXT,
    "data" JSONB NOT NULL DEFAULT '{}',
    "active" BOOLEAN NOT NULL DEFAULT true,
    "createdById" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "MasterGlobal_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "CatalogueEntry_key_key" ON "CatalogueEntry"("key");

-- CreateIndex
CREATE INDEX "CatalogueEntry_kind_sort_idx" ON "CatalogueEntry"("kind", "sort");

-- CreateIndex
CREATE INDEX "CatalogueEntry_ownerTenantId_idx" ON "CatalogueEntry"("ownerTenantId");

-- CreateIndex
CREATE INDEX "CatalogueAccess_entryKey_idx" ON "CatalogueAccess"("entryKey");

-- CreateIndex
CREATE UNIQUE INDEX "MasterGlobal_list_valueKey_key" ON "MasterGlobal"("list", "valueKey");

-- CreateIndex
CREATE INDEX "Bid_tenantId_industryKey_idx" ON "Bid"("tenantId", "industryKey");

