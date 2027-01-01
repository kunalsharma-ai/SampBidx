-- Takes back 20270125090000_sampconnect_opening. Nothing of value is lost: its rows live for 60 seconds.
DROP TABLE "SampConnectOpening";
DELETE FROM "_prisma_migrations" WHERE "migration_name" = '20270125090000_sampconnect_opening';
