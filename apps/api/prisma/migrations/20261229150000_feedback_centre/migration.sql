-- Feedback & Suggestions Centre: submissions, their history, planned work and the settings of the Console. Only new tables.
-- CreateTable
CREATE TABLE "Feedback" (
    "id" TEXT NOT NULL,
    "ref" TEXT NOT NULL,
    "tenantId" TEXT NOT NULL,
    "userId" TEXT,
    "submitKey" TEXT NOT NULL,
    "anonymous" BOOLEAN NOT NULL DEFAULT false,
    "authorName" TEXT,
    "authorEmail" TEXT,
    "authorRole" TEXT,
    "tenantName" TEXT NOT NULL,
    "workspaceId" TEXT,
    "workspaceName" TEXT,
    "category" TEXT NOT NULL,
    "kind" TEXT NOT NULL,
    "title" TEXT NOT NULL,
    "subject" TEXT,
    "module" TEXT,
    "description" TEXT NOT NULL,
    "answers" JSONB NOT NULL DEFAULT '[]',
    "priority" TEXT,
    "rating" INTEGER,
    "attachmentIds" TEXT[],
    "recordingId" TEXT,
    "context" JSONB NOT NULL DEFAULT '{}',
    "status" TEXT NOT NULL DEFAULT 'SUBMITTED',
    "waitFrom" TEXT,
    "assignee" TEXT,
    "assigneeName" TEXT,
    "topicId" TEXT,
    "resolution" TEXT,
    "resolvedAt" TIMESTAMP(3),
    "resolvedByName" TEXT,
    "closedAt" TIMESTAMP(3),
    "closedByName" TEXT,
    "firstResponseAt" TIMESTAMP(3),
    "reopened" INTEGER NOT NULL DEFAULT 0,
    "version" INTEGER NOT NULL DEFAULT 1,
    "archivedAt" TIMESTAMP(3),
    "archivedByName" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "Feedback_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "FeedbackEntry" (
    "id" TEXT NOT NULL,
    "feedbackId" TEXT NOT NULL,
    "kind" TEXT NOT NULL,
    "side" TEXT NOT NULL,
    "internal" BOOLEAN NOT NULL DEFAULT false,
    "text" TEXT,
    "details" JSONB NOT NULL DEFAULT '{}',
    "attachmentIds" TEXT[],
    "actorId" TEXT,
    "actorName" TEXT,
    "mails" JSONB NOT NULL DEFAULT '[]',
    "at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "FeedbackEntry_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "FeedbackTopic" (
    "id" TEXT NOT NULL,
    "kind" TEXT NOT NULL,
    "title" TEXT NOT NULL,
    "text" TEXT,
    "link" TEXT,
    "targetVersion" TEXT,
    "state" TEXT NOT NULL DEFAULT 'OPEN',
    "createdByName" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "FeedbackTopic_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "FeedbackSettings" (
    "id" TEXT NOT NULL DEFAULT 'one',
    "data" JSONB NOT NULL DEFAULT '{}',
    "version" INTEGER NOT NULL DEFAULT 0,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    "updatedBy" TEXT,

    CONSTRAINT "FeedbackSettings_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "Feedback_ref_key" ON "Feedback"("ref");

-- CreateIndex
CREATE INDEX "Feedback_tenantId_createdAt_idx" ON "Feedback"("tenantId", "createdAt");

-- CreateIndex
CREATE INDEX "Feedback_userId_createdAt_idx" ON "Feedback"("userId", "createdAt");

-- CreateIndex
CREATE INDEX "Feedback_status_createdAt_idx" ON "Feedback"("status", "createdAt");

-- CreateIndex
CREATE INDEX "Feedback_category_createdAt_idx" ON "Feedback"("category", "createdAt");

-- CreateIndex
CREATE INDEX "Feedback_topicId_idx" ON "Feedback"("topicId");

-- CreateIndex
CREATE UNIQUE INDEX "Feedback_userId_submitKey_key" ON "Feedback"("userId", "submitKey");

-- CreateIndex
CREATE INDEX "FeedbackEntry_feedbackId_at_idx" ON "FeedbackEntry"("feedbackId", "at");

-- AddForeignKey
ALTER TABLE "Feedback" ADD CONSTRAINT "Feedback_topicId_fkey" FOREIGN KEY ("topicId") REFERENCES "FeedbackTopic"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "FeedbackEntry" ADD CONSTRAINT "FeedbackEntry_feedbackId_fkey" FOREIGN KEY ("feedbackId") REFERENCES "Feedback"("id") ON DELETE CASCADE ON UPDATE CASCADE;

