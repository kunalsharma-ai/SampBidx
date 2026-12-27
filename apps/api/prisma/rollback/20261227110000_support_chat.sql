-- Forgets which SampConnect chat is the support chat of a client. The chat itself stays in SampConnect.
ALTER TABLE "SampConnectState" DROP COLUMN IF EXISTS "supportConversationId",
DROP COLUMN IF EXISTS "supportMemberIds",
DROP COLUMN IF EXISTS "supportSentIds",
DROP COLUMN IF EXISTS "supportUnread",
DROP COLUMN IF EXISTS "supportCheckedAt";
