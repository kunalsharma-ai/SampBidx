-- Removes the source labels and the list of imported files. Clients that were imported stay.
DROP TABLE IF EXISTS "ClientImport";
ALTER TABLE "Company" DROP COLUMN IF EXISTS "sourceData";
ALTER TABLE "Company" DROP COLUMN IF EXISTS "sources";
