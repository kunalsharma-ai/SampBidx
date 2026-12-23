-- CreateTable
CREATE TABLE "IntegrationUserLink" (
    "id" TEXT NOT NULL,
    "tenantId" TEXT NOT NULL,
    "provider" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "status" TEXT NOT NULL,
    "externalId" TEXT,
    "checkedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "IntegrationUserLink_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "IntegrationUserLink_tenantId_provider_userId_key" ON "IntegrationUserLink"("tenantId", "provider", "userId");

-- The old SAMPCONNECT test called an address that does not check the key, so it has to be passed again with the new one.
UPDATE "IntegrationConnection" SET "status" = 'CONFIGURED' WHERE "provider" = 'sampconnect' AND "status" = 'CONNECTED';
