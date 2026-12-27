-- AlterTable
ALTER TABLE "Plan" ADD COLUMN     "category" TEXT NOT NULL DEFAULT '',
ADD COLUMN     "listed" BOOLEAN NOT NULL DEFAULT false;

-- CreateTable
CREATE TABLE "CompanyProfile" (
    "tenantId" TEXT NOT NULL,
    "data" JSONB NOT NULL DEFAULT '{}',
    "setup" JSONB NOT NULL DEFAULT '{}',
    "commercial" JSONB NOT NULL DEFAULT '{}',
    "announced" JSONB,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    "updatedById" TEXT,

    CONSTRAINT "CompanyProfile_pkey" PRIMARY KEY ("tenantId")
);

-- CreateTable
CREATE TABLE "CompanyOffice" (
    "id" TEXT NOT NULL,
    "tenantId" TEXT NOT NULL,
    "kind" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "address" TEXT NOT NULL DEFAULT '',
    "country" TEXT,
    "state" TEXT,
    "city" TEXT,
    "postal" TEXT,
    "phone" TEXT,
    "timeZone" TEXT,
    "archivedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "CompanyOffice_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "CompanyFile" (
    "id" TEXT NOT NULL,
    "tenantId" TEXT NOT NULL,
    "attachmentId" TEXT NOT NULL,
    "kind" TEXT NOT NULL,
    "title" TEXT NOT NULL,
    "note" TEXT,
    "expiresAt" TIMESTAMP(3),
    "uploadedById" TEXT NOT NULL,
    "archivedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "CompanyFile_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "SubscriptionPayment" (
    "id" TEXT NOT NULL,
    "tenantId" TEXT NOT NULL,
    "number" TEXT NOT NULL,
    "planName" TEXT NOT NULL,
    "description" TEXT NOT NULL DEFAULT '',
    "periodFrom" TIMESTAMP(3),
    "periodTo" TIMESTAMP(3),
    "amount" DECIMAL(14,2) NOT NULL,
    "taxLabel" TEXT NOT NULL DEFAULT '',
    "taxAmount" DECIMAL(14,2) NOT NULL DEFAULT 0,
    "total" DECIMAL(14,2) NOT NULL,
    "currency" TEXT NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'DUE',
    "issuedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "dueAt" TIMESTAMP(3),
    "paidAt" TIMESTAMP(3),
    "method" TEXT,
    "reference" TEXT,
    "billTo" JSONB NOT NULL DEFAULT '{}',
    "createdById" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "SubscriptionPayment_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "UsageCounter" (
    "tenantId" TEXT NOT NULL,
    "key" TEXT NOT NULL,
    "month" TEXT NOT NULL,
    "used" INTEGER NOT NULL DEFAULT 0,

    CONSTRAINT "UsageCounter_pkey" PRIMARY KEY ("tenantId","key","month")
);

-- CreateTable
CREATE TABLE "UsageNotice" (
    "tenantId" TEXT NOT NULL,
    "key" TEXT NOT NULL,
    "period" TEXT NOT NULL,
    "level" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "UsageNotice_pkey" PRIMARY KEY ("tenantId","key","period")
);

-- CreateIndex
CREATE INDEX "CompanyOffice_tenantId_idx" ON "CompanyOffice"("tenantId");

-- CreateIndex
CREATE UNIQUE INDEX "CompanyFile_attachmentId_key" ON "CompanyFile"("attachmentId");

-- CreateIndex
CREATE INDEX "CompanyFile_tenantId_idx" ON "CompanyFile"("tenantId");

-- CreateIndex
CREATE UNIQUE INDEX "SubscriptionPayment_number_key" ON "SubscriptionPayment"("number");

-- CreateIndex
CREATE INDEX "SubscriptionPayment_tenantId_issuedAt_idx" ON "SubscriptionPayment"("tenantId", "issuedAt");


-- ------------------------------------------------------------------ Limits set by the Console
-- The database keeps them, so every way in is covered: the pages, imports, other systems and background work.
-- A limit only ever refuses something new. Lowering one never removes or locks anything that exists.

-- The limit of an organisation: its own entry first (null lifts the limit of the plan), then the plan. NULL: no limit.
CREATE FUNCTION sbx_limit(tenant text, k text) RETURNS numeric LANGUAGE sql STABLE AS $$
  SELECT CASE WHEN jsonb_exists(t."limitOverrides", k) THEN (t."limitOverrides" ->> k)::numeric ELSE (p."limits" ->> k)::numeric END
  FROM "Tenant" t LEFT JOIN "Plan" p ON p.id = t."planId" WHERE t.id = tenant
$$;

-- The calendar month of the organisation, in its own time zone
CREATE FUNCTION sbx_month(tenant text) RETURNS text LANGUAGE plpgsql STABLE AS $$
DECLARE zone text;
BEGIN
  SELECT COALESCE(settings #>> '{tat,timezone}', settings #>> '{scheduling,timezone}', 'UTC') INTO zone FROM "Tenant" WHERE id = tenant;
  RETURN to_char(now() AT TIME ZONE COALESCE(zone, 'UTC'), 'YYYY-MM');
EXCEPTION WHEN invalid_parameter_value THEN
  RETURN to_char(now() AT TIME ZONE 'UTC', 'YYYY-MM');
END $$;

CREATE FUNCTION sbx_refuse(k text, most numeric) RETURNS void LANGUAGE plpgsql AS $$
BEGIN
  RAISE EXCEPTION 'sbx_limit:%:%', k, most::float8 USING ERRCODE = 'P0001';
END $$;

-- Adds to a monthly counter. The row stays locked until the transaction ends, so two requests cannot share the last place.
CREATE FUNCTION sbx_count(tenant text, k text, n bigint) RETURNS void LANGUAGE plpgsql AS $$
DECLARE total bigint; most numeric := sbx_limit(tenant, k);
BEGIN
  INSERT INTO "UsageCounter" ("tenantId", "key", "month", "used") VALUES (tenant, k, sbx_month(tenant), n)
    ON CONFLICT ("tenantId", "key", "month") DO UPDATE SET "used" = "UsageCounter"."used" + EXCLUDED."used" RETURNING "used" INTO total;
  IF most IS NOT NULL AND total > most THEN PERFORM sbx_refuse(k, most); END IF;
END $$;

CREATE FUNCTION sbx_rfq_added() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE r record;
BEGIN
  FOR r IN SELECT "tenantId" AS t, count(*) AS n FROM fresh GROUP BY 1 LOOP PERFORM sbx_count(r.t, 'rfqsPerMonth', r.n); END LOOP;
  RETURN NULL;
END $$;
CREATE TRIGGER sbx_rfq_added AFTER INSERT ON "Rfq" REFERENCING NEW TABLE AS fresh FOR EACH STATEMENT EXECUTE FUNCTION sbx_rfq_added();

CREATE FUNCTION sbx_report_added() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE r record;
BEGIN
  FOR r IN SELECT "tenantId" AS t, count(*) AS n FROM fresh GROUP BY 1 LOOP PERFORM sbx_count(r.t, 'reportsPerMonth', r.n); END LOOP;
  RETURN NULL;
END $$;
CREATE TRIGGER sbx_report_added AFTER INSERT ON "ReportExport" REFERENCING NEW TABLE AS fresh FOR EACH STATEMENT EXECUTE FUNCTION sbx_report_added();

-- Files that people attach. Quotation PDFs, reports, e-mail and support files, logos and what clients send in are never held back.
CREATE FUNCTION sbx_people_file(scope text) RETURNS boolean LANGUAGE sql IMMUTABLE AS $$
  SELECT scope IN ('procurement', 'remark', 'contract', 'rfq', 'vendor_quote', 'submission', 'client_document', 'onboarding', 'company_file')
$$;
CREATE FUNCTION sbx_file_added() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE r record; most numeric; used numeric;
BEGIN
  FOR r IN SELECT "tenantId" AS t, count(*) AS n FROM fresh WHERE "tenantId" IS NOT NULL AND sbx_people_file("scope") GROUP BY 1 LOOP
    PERFORM sbx_count(r.t, 'uploadsPerMonth', r.n);
    most := COALESCE(sbx_limit(r.t, 'storageGb'), 5);
    SELECT COALESCE((SELECT sum("size") FROM "Attachment" WHERE "tenantId" = r.t), 0) + COALESCE((SELECT sum("size") FROM "LogArchive" WHERE "tenantId" = r.t), 0) INTO used;
    IF used > most * 1073741824 THEN PERFORM sbx_refuse('storageGb', most); END IF;
  END LOOP;
  RETURN NULL;
END $$;
CREATE TRIGGER sbx_file_added AFTER INSERT ON "Attachment" REFERENCING NEW TABLE AS fresh FOR EACH STATEMENT EXECUTE FUNCTION sbx_file_added();

-- Clients and vendors. A company that is both counts on both sides.
CREATE FUNCTION sbx_check_companies(tenant text, k text, kinds text[]) RETURNS void LANGUAGE plpgsql AS $$
DECLARE most numeric := sbx_limit(tenant, k); n bigint;
BEGIN
  IF most IS NULL THEN RETURN; END IF;
  PERFORM pg_advisory_xact_lock(hashtext('sbx_limit:' || k || ':' || tenant));
  SELECT count(*) INTO n FROM "Company" WHERE "tenantId" = tenant AND "archivedAt" IS NULL AND "type"::text = ANY (kinds);
  IF n > most THEN PERFORM sbx_refuse(k, most); END IF;
END $$;
CREATE FUNCTION sbx_company_added() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE r record;
BEGIN
  FOR r IN SELECT "tenantId" AS t, bool_or("type"::text IN ('CLIENT', 'BOTH')) AS c, bool_or("type"::text IN ('VENDOR', 'BOTH')) AS v FROM fresh WHERE "archivedAt" IS NULL GROUP BY 1 LOOP
    IF r.c THEN PERFORM sbx_check_companies(r.t, 'clients', ARRAY['CLIENT', 'BOTH']); END IF;
    IF r.v THEN PERFORM sbx_check_companies(r.t, 'vendors', ARRAY['VENDOR', 'BOTH']); END IF;
  END LOOP;
  RETURN NULL;
END $$;
CREATE TRIGGER sbx_company_added AFTER INSERT ON "Company" REFERENCING NEW TABLE AS fresh FOR EACH STATEMENT EXECUTE FUNCTION sbx_company_added();
CREATE FUNCTION sbx_company_changed() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF NEW."type"::text IN ('CLIENT', 'BOTH') AND (OLD."archivedAt" IS NOT NULL OR OLD."type"::text NOT IN ('CLIENT', 'BOTH')) THEN PERFORM sbx_check_companies(NEW."tenantId", 'clients', ARRAY['CLIENT', 'BOTH']); END IF;
  IF NEW."type"::text IN ('VENDOR', 'BOTH') AND (OLD."archivedAt" IS NOT NULL OR OLD."type"::text NOT IN ('VENDOR', 'BOTH')) THEN PERFORM sbx_check_companies(NEW."tenantId", 'vendors', ARRAY['VENDOR', 'BOTH']); END IF;
  RETURN NULL;
END $$;
CREATE TRIGGER sbx_company_changed AFTER UPDATE ON "Company" FOR EACH ROW
  WHEN (NEW."archivedAt" IS NULL AND (OLD."archivedAt" IS NOT NULL OR OLD."type" IS DISTINCT FROM NEW."type")) EXECUTE FUNCTION sbx_company_changed();

-- Optional maximums for Super Admins and Admins, inside the total number of users
CREATE FUNCTION sbx_role_taken() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE k text := CASE NEW."role"::text WHEN 'SUPER_ADMIN' THEN 'superAdmins' WHEN 'ADMIN' THEN 'admins' END; most numeric; n bigint;
BEGIN
  IF k IS NULL OR NEW."tenantId" IS NULL OR NEW."status"::text <> 'ACTIVE' THEN RETURN NULL; END IF;
  IF TG_OP = 'UPDATE' THEN IF OLD."status" = NEW."status" AND OLD."role" IS NOT DISTINCT FROM NEW."role" THEN RETURN NULL; END IF; END IF;
  most := sbx_limit(NEW."tenantId", k);
  IF most IS NULL THEN RETURN NULL; END IF;
  PERFORM pg_advisory_xact_lock(hashtext('sbx_limit:' || k || ':' || NEW."tenantId"));
  SELECT count(*) INTO n FROM "User" WHERE "tenantId" = NEW."tenantId" AND "status"::text = 'ACTIVE' AND "role" = NEW."role";
  IF n > most THEN PERFORM sbx_refuse(k, most); END IF;
  RETURN NULL;
END $$;
CREATE TRIGGER sbx_role_taken AFTER INSERT OR UPDATE OF "role", "status" ON "User" FOR EACH ROW EXECUTE FUNCTION sbx_role_taken();

-- The running month starts with what is already there
INSERT INTO "UsageCounter" ("tenantId", "key", "month", "used")
  SELECT t.id, 'rfqsPerMonth', sbx_month(t.id), count(*) FROM "Tenant" t JOIN "Rfq" r ON r."tenantId" = t.id WHERE r."createdAt" >= date_trunc('month', now()) GROUP BY 1, 3
  UNION ALL SELECT t.id, 'reportsPerMonth', sbx_month(t.id), count(*) FROM "Tenant" t JOIN "ReportExport" r ON r."tenantId" = t.id WHERE r."createdAt" >= date_trunc('month', now()) GROUP BY 1, 3
  UNION ALL SELECT t.id, 'uploadsPerMonth', sbx_month(t.id), count(*) FROM "Tenant" t JOIN "Attachment" a ON a."tenantId" = t.id WHERE a."createdAt" >= date_trunc('month', now()) AND sbx_people_file(a."scope") GROUP BY 1, 3;
