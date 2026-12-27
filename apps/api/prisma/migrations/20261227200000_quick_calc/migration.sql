-- QuickCalc: each person's own calculator settings and history.
CREATE TABLE "CalculatorSetting" (
    "userId" TEXT NOT NULL,
    "data" JSONB NOT NULL DEFAULT '{}',
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "CalculatorSetting_pkey" PRIMARY KEY ("userId")
);

CREATE TABLE "CalculatorEntry" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "tool" TEXT NOT NULL DEFAULT 'calc',
    "expression" TEXT NOT NULL,
    "result" TEXT NOT NULL,
    "full" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "CalculatorEntry_pkey" PRIMARY KEY ("id")
);

CREATE INDEX "CalculatorEntry_userId_createdAt_idx" ON "CalculatorEntry"("userId", "createdAt");

ALTER TABLE "CalculatorSetting" ADD CONSTRAINT "CalculatorSetting_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "CalculatorEntry" ADD CONSTRAINT "CalculatorEntry_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

