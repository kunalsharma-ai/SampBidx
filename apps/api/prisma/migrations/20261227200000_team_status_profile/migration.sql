-- Team Status (live availability) and My Profile. Existing accounts, names, designations and phone numbers stay where they are.
-- AlterTable
ALTER TABLE "Session" ADD COLUMN     "activeAt" TIMESTAMP(3),
ADD COLUMN     "beatAt" TIMESTAMP(3);

-- CreateTable
CREATE TABLE "Presence" (
    "userId" TEXT NOT NULL,
    "tenantId" TEXT,
    "shown" TEXT NOT NULL DEFAULT 'OFFLINE',
    "since" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "manual" TEXT,
    "until" TIMESTAMP(3),
    "mood" TEXT,
    "message" TEXT,
    "audience" TEXT NOT NULL DEFAULT 'ORG',
    "audienceIds" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "lastActiveAt" TIMESTAMP(3),
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "Presence_pkey" PRIMARY KEY ("userId")
);

-- CreateTable
CREATE TABLE "Profile" (
    "userId" TEXT NOT NULL,
    "data" JSONB NOT NULL DEFAULT '{}',
    "sealed" TEXT,
    "photoId" TEXT,
    "bannerId" TEXT,
    "ownPhone" BOOLEAN NOT NULL DEFAULT false,
    "completion" INTEGER NOT NULL DEFAULT 0,
    "version" INTEGER NOT NULL DEFAULT 1,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "Profile_pkey" PRIMARY KEY ("userId")
);

-- CreateIndex
CREATE INDEX "Presence_tenantId_idx" ON "Presence"("tenantId");

-- CreateIndex
CREATE INDEX "Presence_shown_idx" ON "Presence"("shown");

-- AddForeignKey
ALTER TABLE "Presence" ADD CONSTRAINT "Presence_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Profile" ADD CONSTRAINT "Profile_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- Every plan and organisation gets both; the Console and Super Admins can take them away again.
UPDATE "Plan" SET "features" = array_append("features", 'team_status') WHERE NOT ('team_status' = ANY("features"));
UPDATE "Plan" SET "features" = array_append("features", 'team_profiles') WHERE NOT ('team_profiles' = ANY("features"));
UPDATE "Tenant" SET "extraFeatures" = "extraFeatures" || ARRAY['team_status','team_profiles'] WHERE "planId" IS NULL;
