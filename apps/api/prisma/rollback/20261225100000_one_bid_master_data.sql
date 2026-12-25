-- Undoes 20261225100000_one_bid_master_data. Run it before the rollbacks of the older migrations:
--   psql "$DATABASE_URL" -v ON_ERROR_STOP=1 -1 -f prisma/rollback/20261225100000_one_bid_master_data.sql
-- Bids, clients, the earlier catalog and industries stay. Entries added in Master Data and segment-wise price tables are lost.
-- Bids that were started without an RFQ keep the request record they got; the older version shows it as an RFQ with the bid's number.
DROP TABLE "MasterItem";
ALTER TABLE "Tenant" DROP COLUMN "masterSeededAt";
ALTER TABLE "RateCard" DROP COLUMN "segments", DROP COLUMN "markets";
DELETE FROM "_prisma_migrations" WHERE migration_name = '20261225100000_one_bid_master_data';
