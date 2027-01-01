-- One-click opening from SampConnect: an exchanged code waits here for at most 60 seconds, until the browser comes back for it.
CREATE TABLE "SampConnectOpening" (
    "id" TEXT NOT NULL,
    "refHash" TEXT NOT NULL,
    "tenantId" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "twoStep" BOOLEAN NOT NULL,
    "askedUserId" TEXT,
    "expiresAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "SampConnectOpening_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "SampConnectOpening_refHash_key" ON "SampConnectOpening"("refHash");
CREATE INDEX "SampConnectOpening_expiresAt_idx" ON "SampConnectOpening"("expiresAt");
