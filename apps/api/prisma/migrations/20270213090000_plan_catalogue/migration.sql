-- Plans managed from the Master Samp Console and shown on both websites. Only new columns; nothing that exists changes.
ALTER TABLE "Plan" ADD COLUMN "priceText" TEXT NOT NULL DEFAULT '',
  ADD COLUMN "priceHidden" BOOLEAN NOT NULL DEFAULT false,
  ADD COLUMN "points" TEXT[] NOT NULL DEFAULT ARRAY[]::TEXT[],
  ADD COLUMN "sortOrder" INTEGER NOT NULL DEFAULT 0;
