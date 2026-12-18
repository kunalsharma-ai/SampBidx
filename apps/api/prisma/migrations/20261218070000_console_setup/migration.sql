-- First-run Console Admin setup code (only its keyed hash is stored)
ALTER TABLE "SystemState" ADD COLUMN "setupCodeHash" TEXT;
ALTER TABLE "SystemState" ADD COLUMN "setupCodeExpiresAt" TIMESTAMP(3);
ALTER TABLE "SystemState" ADD COLUMN "setupCodeAttempts" INTEGER NOT NULL DEFAULT 0;
ALTER TABLE "SystemState" ADD COLUMN "setupCodeUsedAt" TIMESTAMP(3);
