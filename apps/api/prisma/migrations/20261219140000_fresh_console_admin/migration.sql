-- Fresh Console Admin setup.
-- Earlier releases created the Console Admin on one fixed, built-in email. That account is removed here so the
-- first-run setup page (/console/setup) opens again and the Console Admin is created with an email they choose.
-- Client workspaces, their users and their data are not touched. The audit log is append-only and keeps its history.
DELETE FROM "Session" WHERE "userId" IN (SELECT "id" FROM "User" WHERE "isPlatform");
DELETE FROM "UserIdentity" WHERE "userId" IN (SELECT "id" FROM "User" WHERE "isPlatform");
DELETE FROM "AuthCode" WHERE "userId" IN (SELECT "id" FROM "User" WHERE "isPlatform") OR "email" IN (SELECT "email" FROM "User" WHERE "isPlatform");
DELETE FROM "LoginEvent" WHERE "console" OR "userId" IN (SELECT "id" FROM "User" WHERE "isPlatform");
DELETE FROM "Notification" WHERE "userId" IN (SELECT "id" FROM "User" WHERE "isPlatform");
DELETE FROM "OAuthState" WHERE "userId" IN (SELECT "id" FROM "User" WHERE "isPlatform");
DELETE FROM "ConversationMember" WHERE "userId" IN (SELECT "id" FROM "User" WHERE "isPlatform");
UPDATE "SupportTicket" SET "assigneeId" = NULL WHERE "assigneeId" IN (SELECT "id" FROM "User" WHERE "isPlatform");
DELETE FROM "User" WHERE "isPlatform";
UPDATE "SystemState" SET "setupCompleted" = false, "setupAt" = NULL, "setupCodeHash" = NULL, "setupCodeExpiresAt" = NULL, "setupCodeAttempts" = 0, "setupCodeUsedAt" = NULL;
