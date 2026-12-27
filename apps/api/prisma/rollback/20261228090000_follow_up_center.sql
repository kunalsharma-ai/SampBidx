-- Takes the Follow-Up Center and the e-mail chains out again. Mails, plans and follow-up tasks stay; the policy, its history and the stored chains are deleted.
UPDATE "FollowUpTask" SET "status" = 'PENDING' WHERE "status" = 'PAUSED';
DROP INDEX IF EXISTS "FollowUpSequence_one_open_per_bid", "FollowUpTask_one_open_per_plan", "EmailLog_starred_idx", "EmailLog_conversationId_sentAt_idx", "EmailLog_bidId_idx", "FollowUpTask_sequenceId_idx", "FollowUpTask_clientId_idx";
ALTER TABLE "FollowUpTask" DROP CONSTRAINT IF EXISTS "FollowUpTask_sequenceId_fkey";
ALTER TABLE "FollowUpTask" DROP COLUMN "sequenceId", DROP COLUMN "number", DROP COLUMN "category", DROP COLUMN "priority", DROP COLUMN "clientId", DROP COLUMN "templateId", DROP COLUMN "emailLogId", DROP COLUMN "startedAt", DROP COLUMN "sentAt", DROP COLUMN "respondedAt", DROP COLUMN "remindedAt", DROP COLUMN "escalatedAt";
ALTER TABLE "FollowUpSequence" DROP COLUMN "origin", DROP COLUMN "ownerId", DROP COLUMN "purpose", DROP COLUMN "emailLogId", DROP COLUMN "conversationId", DROP COLUMN "category", DROP COLUMN "priority", DROP COLUMN "policyVersion", DROP COLUMN "ruleName", DROP COLUMN "replySeenAt";
ALTER TABLE "EmailLog" DROP COLUMN "purpose", DROP COLUMN "followUp", DROP COLUMN "followUpAt", DROP COLUMN "sequenceId", DROP COLUMN "conversationId", DROP COLUMN "inReplyTo", DROP COLUMN "references", DROP COLUMN "starredBy", DROP COLUMN "archivedBy";
ALTER TABLE "MailTemplate" DROP COLUMN "stage", DROP COLUMN "teamIds";
ALTER TABLE "MailUserSettings" DROP COLUMN "copyToMe";
ALTER TABLE "ScheduledSend" DROP COLUMN "chain", DROP COLUMN "followUp";
ALTER TABLE "Bid" DROP COLUMN "conversationId";
DROP TABLE IF EXISTS "FollowUpPolicy", "MailConversation";
UPDATE "Plan" SET "features" = array_remove(array_remove(array_remove("features", 'follow_up_policy'), 'follow_up_templates'), 'follow_up_control');
UPDATE "Tenant" SET "extraFeatures" = array_remove(array_remove(array_remove("extraFeatures", 'follow_up_policy'), 'follow_up_templates'), 'follow_up_control'), "removedFeatures" = array_remove(array_remove(array_remove("removedFeatures", 'follow_up_policy'), 'follow_up_templates'), 'follow_up_control');
DELETE FROM "_prisma_migrations" WHERE migration_name = '20261228090000_follow_up_center';
