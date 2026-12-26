-- Nothing to undo: Company.salesOwnerId still holds what it held before. People who joined the directory can be made inactive there.
DELETE FROM "_prisma_migrations" WHERE migration_name = '20261228100000_one_relationship_owner';
