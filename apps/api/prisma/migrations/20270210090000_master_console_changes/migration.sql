-- Changes made through the Master Samp Console: the answer to each, so that none is made twice.
CREATE TABLE "MasterCommand" (
  "id" TEXT NOT NULL,
  "type" TEXT NOT NULL,
  "request" TEXT NOT NULL,
  "result" JSONB,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "finishedAt" TIMESTAMP(3),
  CONSTRAINT "MasterCommand_pkey" PRIMARY KEY ("id")
);
-- One-time codes that open the Console from the Master Samp Console. Only a hash is kept, for one minute.
CREATE TABLE "MasterLaunch" (
  "codeHash" TEXT NOT NULL,
  "userId" TEXT NOT NULL,
  "masterId" TEXT NOT NULL,
  "masterName" TEXT NOT NULL,
  "expiresAt" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "MasterLaunch_pkey" PRIMARY KEY ("codeHash")
);
CREATE INDEX "MasterLaunch_expiresAt_idx" ON "MasterLaunch"("expiresAt");
