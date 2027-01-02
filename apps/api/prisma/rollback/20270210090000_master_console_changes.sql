-- Takes the migration back. Remove MASTER_CONSOLE_KEYS first: without these tables no change and no opening of the Console works.
DROP TABLE IF EXISTS "MasterLaunch";
DROP TABLE IF EXISTS "MasterCommand";
