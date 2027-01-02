-- The connection to the Master Samp Console: the ids of used requests, so that none is accepted twice. Rows are removed after they expire.
CREATE TABLE "MasterRequest" (
  "jti" TEXT NOT NULL,
  "expiresAt" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "MasterRequest_pkey" PRIMARY KEY ("jti")
);
CREATE INDEX "MasterRequest_expiresAt_idx" ON "MasterRequest"("expiresAt");
