-- CreateTable
CREATE TABLE "ControlNode" (
    "key" TEXT NOT NULL,
    "kind" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "parent" TEXT,
    "feature" TEXT,
    "search" TEXT NOT NULL DEFAULT '',
    "data" JSONB NOT NULL DEFAULT '{}',
    "firstSeenAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "retiredAt" TIMESTAMP(3),
    "reviewedAt" TIMESTAMP(3),

    CONSTRAINT "ControlNode_pkey" PRIMARY KEY ("key")
);

-- CreateTable
CREATE TABLE "ControlRule" (
    "id" TEXT NOT NULL,
    "node" TEXT NOT NULL,
    "scope" TEXT NOT NULL,
    "tenantId" TEXT,
    "target" TEXT,
    "effect" JSONB NOT NULL,
    "strict" BOOLEAN NOT NULL DEFAULT true,
    "startsAt" TIMESTAMP(3),
    "until" TIMESTAMP(3),
    "reason" TEXT,
    "createdById" TEXT,
    "createdByName" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "ControlRule_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ControlChange" (
    "id" BIGSERIAL NOT NULL,
    "node" TEXT NOT NULL,
    "nodeName" TEXT NOT NULL,
    "kind" TEXT NOT NULL,
    "scope" TEXT NOT NULL,
    "tenantId" TEXT,
    "tenantName" TEXT,
    "target" TEXT,
    "targetName" TEXT,
    "before" JSONB,
    "after" JSONB,
    "reason" TEXT,
    "byId" TEXT,
    "byName" TEXT NOT NULL,
    "batchId" TEXT,
    "at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "ControlChange_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "CustomField" (
    "id" TEXT NOT NULL,
    "record" TEXT NOT NULL,
    "key" TEXT NOT NULL,
    "label" TEXT NOT NULL,
    "hint" TEXT,
    "type" TEXT NOT NULL,
    "options" TEXT[],
    "required" BOOLEAN NOT NULL DEFAULT false,
    "order" INTEGER NOT NULL DEFAULT 0,
    "tenantId" TEXT,
    "archivedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "CustomField_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "CustomValue" (
    "tenantId" TEXT NOT NULL,
    "record" TEXT NOT NULL,
    "recordId" TEXT NOT NULL,
    "fieldId" TEXT NOT NULL,
    "value" TEXT NOT NULL,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    "byId" TEXT,

    CONSTRAINT "CustomValue_pkey" PRIMARY KEY ("record","recordId","fieldId")
);

-- CreateTable
CREATE TABLE "CentralEntry" (
    "id" TEXT NOT NULL,
    "list" TEXT NOT NULL,
    "value" TEXT NOT NULL,
    "valueKey" TEXT NOT NULL,
    "note" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "CentralEntry_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "ControlNode_kind_parent_idx" ON "ControlNode"("kind", "parent");

-- CreateIndex
CREATE INDEX "ControlNode_feature_idx" ON "ControlNode"("feature");

-- CreateIndex
CREATE INDEX "ControlRule_node_idx" ON "ControlRule"("node");

-- CreateIndex
CREATE INDEX "ControlRule_tenantId_idx" ON "ControlRule"("tenantId");

-- CreateIndex
CREATE INDEX "ControlChange_node_at_idx" ON "ControlChange"("node", "at");

-- CreateIndex
CREATE INDEX "ControlChange_tenantId_at_idx" ON "ControlChange"("tenantId", "at");

-- CreateIndex
CREATE INDEX "ControlChange_at_idx" ON "ControlChange"("at");

-- CreateIndex
CREATE INDEX "CustomField_record_idx" ON "CustomField"("record");

-- CreateIndex
CREATE INDEX "CustomValue_tenantId_record_idx" ON "CustomValue"("tenantId", "record");

-- CreateIndex
CREATE UNIQUE INDEX "CentralEntry_list_valueKey_key" ON "CentralEntry"("list", "valueKey");


-- One rule for each node and scope, also where the organisation or the target is empty
CREATE UNIQUE INDEX "ControlRule_one" ON "ControlRule" ("node", "scope", COALESCE("tenantId", ''), COALESCE("target", ''));
CREATE UNIQUE INDEX "CustomField_one" ON "CustomField" ("record", "key", COALESCE("tenantId", ''));
-- The history of the control centre can be added to, never changed
CREATE TRIGGER control_change_no_change BEFORE UPDATE OR DELETE ON "ControlChange" FOR EACH ROW EXECUTE FUNCTION bid_history_immutable();
