-- Free trials started by the Master Samp Console: what a trial includes (one row, once it was changed there), and the answer to each start.
CREATE TABLE "MasterTrialOffer" (
  "id" INTEGER NOT NULL DEFAULT 1,
  "days" INTEGER NOT NULL,
  "planId" TEXT,
  "extraFeatures" TEXT[],
  "removedFeatures" TEXT[],
  "limits" JSONB NOT NULL DEFAULT '{}',
  "updatedAt" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "MasterTrialOffer_pkey" PRIMARY KEY ("id")
);
CREATE TABLE "MasterTrial" (
  "id" TEXT NOT NULL,
  "tenantId" TEXT,
  "userId" TEXT,
  "result" JSONB,
  "invitingSince" TIMESTAMP(3),
  "invitedAt" TIMESTAMP(3),
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "MasterTrial_pkey" PRIMARY KEY ("id")
);
