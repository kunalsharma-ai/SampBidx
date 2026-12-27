-- Help & Support as one SampConnect chat per client. Old tickets and Team Chat messages are not touched.
ALTER TABLE "SampConnectState" ADD COLUMN "supportConversationId" TEXT,
ADD COLUMN "supportMemberIds" TEXT[] DEFAULT ARRAY[]::TEXT[],
ADD COLUMN "supportSentIds" TEXT[] DEFAULT ARRAY[]::TEXT[],
ADD COLUMN "supportUnread" JSONB NOT NULL DEFAULT '{}',
ADD COLUMN "supportCheckedAt" TIMESTAMP(3);
