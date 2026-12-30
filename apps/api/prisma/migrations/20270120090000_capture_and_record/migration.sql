-- Capture & Record: screenshots, screen recordings and links to them.
-- CreateTable
CREATE TABLE "Capture" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "tenantId" TEXT,
    "kind" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "description" TEXT NOT NULL DEFAULT '',
    "words" TEXT NOT NULL DEFAULT '',
    "search" TEXT NOT NULL DEFAULT '',
    "tags" TEXT[],
    "favourite" BOOLEAN NOT NULL DEFAULT false,
    "folderId" TEXT,
    "mime" TEXT NOT NULL,
    "size" INTEGER NOT NULL,
    "width" INTEGER NOT NULL DEFAULT 0,
    "height" INTEGER NOT NULL DEFAULT 0,
    "durationMs" INTEGER NOT NULL DEFAULT 0,
    "notes" JSONB NOT NULL DEFAULT '[]',
    "thumb" BYTEA,
    "ready" BOOLEAN NOT NULL DEFAULT false,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "Capture_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "CapturePart" (
    "captureId" TEXT NOT NULL,
    "n" INTEGER NOT NULL,
    "data" BYTEA NOT NULL,

    CONSTRAINT "CapturePart_pkey" PRIMARY KEY ("captureId","n")
);

-- CreateTable
CREATE TABLE "CaptureFolder" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "color" TEXT NOT NULL DEFAULT 'blue',
    "position" INTEGER NOT NULL DEFAULT 0,

    CONSTRAINT "CaptureFolder_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "CaptureLink" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "tenantId" TEXT,
    "tokenHash" TEXT NOT NULL,
    "tokenEnc" TEXT NOT NULL,
    "title" TEXT NOT NULL,
    "message" TEXT NOT NULL DEFAULT '',
    "audience" TEXT NOT NULL DEFAULT 'ANYONE',
    "passwordHash" TEXT,
    "allowDownload" BOOLEAN NOT NULL DEFAULT true,
    "expiresAt" TIMESTAMP(3) NOT NULL,
    "views" INTEGER NOT NULL DEFAULT 0,
    "lastViewAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "CaptureLink_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "CaptureLinkItem" (
    "linkId" TEXT NOT NULL,
    "captureId" TEXT NOT NULL,
    "position" INTEGER NOT NULL,

    CONSTRAINT "CaptureLinkItem_pkey" PRIMARY KEY ("linkId","captureId")
);

-- CreateTable
CREATE TABLE "CaptureSetting" (
    "userId" TEXT NOT NULL,
    "data" JSONB NOT NULL DEFAULT '{}',
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "CaptureSetting_pkey" PRIMARY KEY ("userId")
);

-- CreateTable
CREATE TABLE "CaptureRules" (
    "id" TEXT NOT NULL DEFAULT 'one',
    "data" JSONB NOT NULL DEFAULT '{}',
    "updatedAt" TIMESTAMP(3) NOT NULL,
    "updatedBy" TEXT,

    CONSTRAINT "CaptureRules_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "Capture_userId_ready_createdAt_idx" ON "Capture"("userId", "ready", "createdAt");

-- CreateIndex
CREATE INDEX "Capture_tenantId_idx" ON "Capture"("tenantId");

-- CreateIndex
CREATE INDEX "CaptureFolder_userId_idx" ON "CaptureFolder"("userId");

-- CreateIndex
CREATE UNIQUE INDEX "CaptureLink_tokenHash_key" ON "CaptureLink"("tokenHash");

-- CreateIndex
CREATE INDEX "CaptureLink_userId_createdAt_idx" ON "CaptureLink"("userId", "createdAt");

-- CreateIndex
CREATE INDEX "CaptureLinkItem_captureId_idx" ON "CaptureLinkItem"("captureId");

-- AddForeignKey
ALTER TABLE "Capture" ADD CONSTRAINT "Capture_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Capture" ADD CONSTRAINT "Capture_folderId_fkey" FOREIGN KEY ("folderId") REFERENCES "CaptureFolder"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "CapturePart" ADD CONSTRAINT "CapturePart_captureId_fkey" FOREIGN KEY ("captureId") REFERENCES "Capture"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "CaptureFolder" ADD CONSTRAINT "CaptureFolder_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "CaptureLink" ADD CONSTRAINT "CaptureLink_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "CaptureLinkItem" ADD CONSTRAINT "CaptureLinkItem_linkId_fkey" FOREIGN KEY ("linkId") REFERENCES "CaptureLink"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "CaptureLinkItem" ADD CONSTRAINT "CaptureLinkItem_captureId_fkey" FOREIGN KEY ("captureId") REFERENCES "Capture"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "CaptureSetting" ADD CONSTRAINT "CaptureSetting_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;


-- Captures use the storage of the plan like the files people attach
CREATE FUNCTION sbx_capture_bytes(tenant text) RETURNS numeric LANGUAGE sql STABLE AS $$ SELECT COALESCE(sum("size"::bigint), 0) FROM "Capture" WHERE "tenantId" = tenant $$;
CREATE FUNCTION sbx_capture_added() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE most numeric; used numeric;
BEGIN
  IF NEW."tenantId" IS NULL THEN RETURN NULL; END IF;
  most := COALESCE(sbx_limit(NEW."tenantId", 'storageGb'), 5);
  PERFORM pg_advisory_xact_lock(hashtext('sbx_limit:storageGb:' || NEW."tenantId"));
  SELECT COALESCE((SELECT sum("size") FROM "Attachment" WHERE "tenantId" = NEW."tenantId"), 0) + COALESCE((SELECT sum("size") FROM "LogArchive" WHERE "tenantId" = NEW."tenantId"), 0) + sbx_capture_bytes(NEW."tenantId") INTO used;
  IF used > most * 1073741824 THEN PERFORM sbx_refuse('storageGb', most); END IF;
  RETURN NULL;
END $$;
CREATE TRIGGER sbx_capture_added AFTER INSERT ON "Capture" FOR EACH ROW EXECUTE FUNCTION sbx_capture_added();
CREATE OR REPLACE FUNCTION sbx_file_added() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE r record; most numeric; used numeric;
BEGIN
  FOR r IN SELECT "tenantId" AS t, count(*) AS n FROM fresh WHERE "tenantId" IS NOT NULL AND sbx_people_file("scope") GROUP BY 1 LOOP
    PERFORM sbx_count(r.t, 'uploadsPerMonth', r.n);
    most := COALESCE(sbx_limit(r.t, 'storageGb'), 5);
    SELECT COALESCE((SELECT sum("size") FROM "Attachment" WHERE "tenantId" = r.t), 0) + COALESCE((SELECT sum("size") FROM "LogArchive" WHERE "tenantId" = r.t), 0) + sbx_capture_bytes(r.t) INTO used;
    IF used > most * 1073741824 THEN PERFORM sbx_refuse('storageGb', most); END IF;
  END LOOP;
  RETURN NULL;
END $$;
