-- Removes the automatic SampConnect link. Accounts and chats in SampConnect stay as they are.
-- Connections made by the platform hold a key nobody else knows, so they go too; hand-made ones stay.
DELETE FROM "IntegrationConnection" WHERE provider = 'sampconnect' AND options->>'preparedBy' IS NOT NULL;
DROP TABLE IF EXISTS "SampConnectLog";
DROP TABLE IF EXISTS "SampConnectLink";
DROP TABLE IF EXISTS "SampConnectState";
DROP TABLE IF EXISTS "SampConnectConfig";
ALTER TABLE "User" DROP COLUMN IF EXISTS "sampconnectOff";
