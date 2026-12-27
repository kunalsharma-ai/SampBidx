-- My Notes: formatting, folders, tags, links, reminders, earlier versions, files and sharing. Notes written before keep their text.
ALTER TABLE "QuickNote" ADD COLUMN     "archivedAt" TIMESTAMP(3),
ADD COLUMN     "category" TEXT,
ADD COLUMN     "color" TEXT,
ADD COLUMN     "deletedAt" TIMESTAMP(3),
ADD COLUMN     "doc" JSONB,
ADD COLUMN     "draft" BOOLEAN NOT NULL DEFAULT false,
ADD COLUMN     "favourite" BOOLEAN NOT NULL DEFAULT false,
ADD COLUMN     "folderId" TEXT,
ADD COLUMN     "position" DOUBLE PRECISION NOT NULL DEFAULT 0,
ADD COLUMN     "priority" INTEGER NOT NULL DEFAULT 0,
ADD COLUMN     "reviewAt" TIMESTAMP(3),
ADD COLUMN     "reviewKind" TEXT NOT NULL DEFAULT 'REVIEW',
ADD COLUMN     "reviewSentAt" TIMESTAMP(3),
ADD COLUMN     "search" TEXT NOT NULL DEFAULT '',
ADD COLUMN     "starred" BOOLEAN NOT NULL DEFAULT false,
ADD COLUMN     "tags" TEXT[],
ADD COLUMN     "tasksAll" INTEGER NOT NULL DEFAULT 0,
ADD COLUMN     "tasksDone" INTEGER NOT NULL DEFAULT 0,
ADD COLUMN     "tenantId" TEXT,
ADD COLUMN     "title" TEXT NOT NULL DEFAULT '',
ADD COLUMN     "updatedById" TEXT,
ALTER COLUMN "updatedAt" SET DEFAULT CURRENT_TIMESTAMP;

CREATE TABLE "NoteFolder" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "icon" TEXT NOT NULL DEFAULT 'folder',
    "color" TEXT NOT NULL DEFAULT 'yellow',
    "position" INTEGER NOT NULL DEFAULT 0,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "NoteFolder_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "NoteShare" (
    "noteId" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "access" TEXT NOT NULL DEFAULT 'VIEW',
    "pinned" BOOLEAN NOT NULL DEFAULT false,
    "starred" BOOLEAN NOT NULL DEFAULT false,
    "favourite" BOOLEAN NOT NULL DEFAULT false,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "NoteShare_pkey" PRIMARY KEY ("noteId","userId")
);

CREATE TABLE "NoteLink" (
    "id" TEXT NOT NULL,
    "noteId" TEXT NOT NULL,
    "kind" TEXT NOT NULL,
    "refId" TEXT NOT NULL,
    "label" TEXT NOT NULL,
    "search" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "NoteLink_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "NoteReminder" (
    "id" TEXT NOT NULL,
    "noteId" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "kind" TEXT NOT NULL DEFAULT 'reminder',
    "repeat" TEXT NOT NULL DEFAULT 'none',
    "at" TIMESTAMP(3) NOT NULL,
    "timeZone" TEXT NOT NULL,
    "nextAt" TIMESTAMP(3),
    "lastAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "NoteReminder_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "NoteVersion" (
    "id" TEXT NOT NULL,
    "noteId" TEXT NOT NULL,
    "title" TEXT NOT NULL,
    "doc" JSONB,
    "text" TEXT NOT NULL,
    "byId" TEXT,
    "writtenAt" TIMESTAMP(3) NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "NoteVersion_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "NoteEvent" (
    "id" TEXT NOT NULL,
    "noteId" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "type" TEXT NOT NULL,
    "data" JSONB NOT NULL DEFAULT '{}',
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "NoteEvent_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "NoteFile" (
    "attachmentId" TEXT NOT NULL,
    "noteId" TEXT NOT NULL,
    "byId" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "mime" TEXT NOT NULL,
    "size" INTEGER NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "NoteFile_pkey" PRIMARY KEY ("attachmentId")
);

CREATE INDEX "NoteFolder_userId_idx" ON "NoteFolder"("userId");

CREATE INDEX "NoteShare_userId_idx" ON "NoteShare"("userId");

CREATE INDEX "NoteLink_refId_idx" ON "NoteLink"("refId");

CREATE UNIQUE INDEX "NoteLink_noteId_kind_refId_key" ON "NoteLink"("noteId", "kind", "refId");

CREATE INDEX "NoteReminder_nextAt_idx" ON "NoteReminder"("nextAt");

CREATE INDEX "NoteReminder_noteId_userId_idx" ON "NoteReminder"("noteId", "userId");

CREATE INDEX "NoteReminder_userId_nextAt_idx" ON "NoteReminder"("userId", "nextAt");

CREATE INDEX "NoteVersion_noteId_createdAt_idx" ON "NoteVersion"("noteId", "createdAt");

CREATE INDEX "NoteEvent_noteId_createdAt_idx" ON "NoteEvent"("noteId", "createdAt");

CREATE INDEX "NoteFile_noteId_idx" ON "NoteFile"("noteId");

CREATE INDEX "QuickNote_folderId_idx" ON "QuickNote"("folderId");

CREATE INDEX "QuickNote_reviewAt_idx" ON "QuickNote"("reviewAt");

ALTER TABLE "QuickNote" ADD CONSTRAINT "QuickNote_folderId_fkey" FOREIGN KEY ("folderId") REFERENCES "NoteFolder"("id") ON DELETE SET NULL ON UPDATE CASCADE;

ALTER TABLE "NoteFolder" ADD CONSTRAINT "NoteFolder_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "NoteShare" ADD CONSTRAINT "NoteShare_noteId_fkey" FOREIGN KEY ("noteId") REFERENCES "QuickNote"("id") ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "NoteShare" ADD CONSTRAINT "NoteShare_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "NoteLink" ADD CONSTRAINT "NoteLink_noteId_fkey" FOREIGN KEY ("noteId") REFERENCES "QuickNote"("id") ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "NoteReminder" ADD CONSTRAINT "NoteReminder_noteId_fkey" FOREIGN KEY ("noteId") REFERENCES "QuickNote"("id") ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "NoteReminder" ADD CONSTRAINT "NoteReminder_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "NoteVersion" ADD CONSTRAINT "NoteVersion_noteId_fkey" FOREIGN KEY ("noteId") REFERENCES "QuickNote"("id") ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "NoteEvent" ADD CONSTRAINT "NoteEvent_noteId_fkey" FOREIGN KEY ("noteId") REFERENCES "QuickNote"("id") ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "NoteFile" ADD CONSTRAINT "NoteFile_noteId_fkey" FOREIGN KEY ("noteId") REFERENCES "QuickNote"("id") ON DELETE CASCADE ON UPDATE CASCADE;


UPDATE "QuickNote" n SET
  "tenantId" = u."tenantId", "tags" = '{}', "updatedById" = n."userId", "position" = -extract(epoch FROM n."createdAt"),
  "search" = lower(regexp_replace(normalize(n."text", NFD), '[\u0300-\u036f]', '', 'g'))
FROM "User" u WHERE u.id = n."userId";

-- Files in notes count as files that people attach.
CREATE OR REPLACE FUNCTION sbx_people_file(scope text) RETURNS boolean LANGUAGE sql IMMUTABLE AS $$
  SELECT scope IN ('procurement', 'remark', 'contract', 'rfq', 'vendor_quote', 'submission', 'client_document', 'onboarding', 'company_file', 'note')
$$;
