-- AlterTable
ALTER TABLE "User" ADD COLUMN     "sampconnectOff" BOOLEAN NOT NULL DEFAULT false;

-- CreateTable
CREATE TABLE "SampConnectConfig" (
    "id" INTEGER NOT NULL DEFAULT 1,
    "url" TEXT,
    "partnerKeyEnc" TEXT,
    "enabled" BOOLEAN NOT NULL DEFAULT true,
    "webOrigin" TEXT,
    "status" TEXT NOT NULL DEFAULT 'NOT_CONFIGURED',
    "warning" TEXT,
    "lastError" TEXT,
    "lastTestedAt" TIMESTAMP(3),
    "updatedById" TEXT,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "SampConnectConfig_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "SampConnectState" (
    "tenantId" TEXT NOT NULL,
    "given" BOOLEAN NOT NULL DEFAULT true,
    "provisionStatus" TEXT NOT NULL DEFAULT 'NONE',
    "connectTenantId" TEXT,
    "provisionedAt" TIMESTAMP(3),
    "provisionError" TEXT,
    "provisionAttempts" INTEGER NOT NULL DEFAULT 0,
    "provisionNextAt" TIMESTAMP(3),
    "provisionHash" TEXT,
    "planHash" TEXT,
    "peopleCheckedAt" TIMESTAMP(3),
    "busyUntil" TIMESTAMP(3),
    "lastError" TEXT,
    "lastErrorAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "SampConnectState_pkey" PRIMARY KEY ("tenantId")
);

-- CreateTable
CREATE TABLE "SampConnectLink" (
    "id" TEXT NOT NULL,
    "tenantId" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "connectUserId" TEXT,
    "connectEmail" TEXT NOT NULL,
    "displayName" TEXT NOT NULL,
    "status" TEXT NOT NULL,
    "error" TEXT,
    "linkedAt" TIMESTAMP(3),
    "provisionHash" TEXT,
    "deactivated" BOOLEAN NOT NULL DEFAULT false,
    "lastLaunchAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "SampConnectLink_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "SampConnectLog" (
    "id" TEXT NOT NULL,
    "tenantId" TEXT NOT NULL,
    "area" TEXT NOT NULL,
    "direction" TEXT NOT NULL DEFAULT 'OUT',
    "action" TEXT NOT NULL,
    "status" TEXT NOT NULL,
    "message" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "SampConnectLog_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "SampConnectState_provisionStatus_provisionNextAt_idx" ON "SampConnectState"("provisionStatus", "provisionNextAt");

-- CreateIndex
CREATE INDEX "SampConnectLink_userId_idx" ON "SampConnectLink"("userId");

-- CreateIndex
CREATE UNIQUE INDEX "SampConnectLink_tenantId_userId_key" ON "SampConnectLink"("tenantId", "userId");

-- CreateIndex
CREATE INDEX "SampConnectLog_tenantId_createdAt_idx" ON "SampConnectLog"("tenantId", "createdAt");

-- CreateIndex
CREATE INDEX "SampConnectLog_createdAt_idx" ON "SampConnectLog"("createdAt");

-- AddForeignKey
ALTER TABLE "SampConnectState" ADD CONSTRAINT "SampConnectState_tenantId_fkey" FOREIGN KEY ("tenantId") REFERENCES "Tenant"("id") ON DELETE CASCADE ON UPDATE CASCADE;

