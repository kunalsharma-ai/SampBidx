-- CreateTable
CREATE TABLE "SiteEntry" (
    "id" TEXT NOT NULL,
    "kind" TEXT NOT NULL,
    "key" TEXT NOT NULL,
    "sort" INTEGER NOT NULL DEFAULT 0,
    "status" TEXT NOT NULL DEFAULT 'DRAFT',
    "draft" JSONB NOT NULL,
    "live" JSONB,
    "slug" TEXT,
    "builtin" BOOLEAN NOT NULL DEFAULT false,
    "edited" BOOLEAN NOT NULL DEFAULT false,
    "publishedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    "updatedByName" TEXT,

    CONSTRAINT "SiteEntry_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "SiteSetting" (
    "key" TEXT NOT NULL,
    "data" JSONB NOT NULL,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    "updatedByName" TEXT,

    CONSTRAINT "SiteSetting_pkey" PRIMARY KEY ("key")
);

-- CreateTable
CREATE TABLE "SiteEnquiry" (
    "id" TEXT NOT NULL,
    "number" SERIAL NOT NULL,
    "kind" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "email" TEXT NOT NULL,
    "company" TEXT NOT NULL DEFAULT '',
    "phone" TEXT NOT NULL DEFAULT '',
    "subject" TEXT NOT NULL,
    "message" TEXT NOT NULL,
    "page" TEXT NOT NULL DEFAULT '',
    "attachmentIds" TEXT[],
    "status" TEXT NOT NULL DEFAULT 'NEW',
    "note" TEXT NOT NULL DEFAULT '',
    "sentTo" TEXT,
    "mailLogId" TEXT,
    "mailProblem" TEXT,
    "visitor" TEXT,
    "handledByName" TEXT,
    "handledAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "SiteEnquiry_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "SiteFeedback" (
    "id" TEXT NOT NULL,
    "entryId" TEXT NOT NULL,
    "visitor" TEXT NOT NULL,
    "helpful" BOOLEAN NOT NULL,
    "comment" TEXT NOT NULL DEFAULT '',
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "SiteFeedback_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "SiteEntry_key_key" ON "SiteEntry"("key");

-- CreateIndex
CREATE INDEX "SiteEntry_kind_sort_idx" ON "SiteEntry"("kind", "sort");

-- CreateIndex
CREATE UNIQUE INDEX "SiteEntry_kind_slug_key" ON "SiteEntry"("kind", "slug");

-- CreateIndex
CREATE UNIQUE INDEX "SiteEnquiry_number_key" ON "SiteEnquiry"("number");

-- CreateIndex
CREATE INDEX "SiteEnquiry_status_createdAt_idx" ON "SiteEnquiry"("status", "createdAt");

-- CreateIndex
CREATE UNIQUE INDEX "SiteFeedback_entryId_visitor_key" ON "SiteFeedback"("entryId", "visitor");

-- AddForeignKey
ALTER TABLE "SiteFeedback" ADD CONSTRAINT "SiteFeedback_entryId_fkey" FOREIGN KEY ("entryId") REFERENCES "SiteEntry"("id") ON DELETE CASCADE ON UPDATE CASCADE;

