-- Takes the migration back. Remove MASTER_CONSOLE_KEYS first: without this table every signed request fails.
DROP TABLE IF EXISTS "MasterRequest";
