-- Puts the rules of the Console Admin back on the sections and entries of the former menu. Rules made or changed after the update stay
-- unless they stand on a node that is put back. The history is kept, as always.
DELETE FROM "ControlRule" WHERE "createdByName" = 'Menu put into eight sections';
DELETE FROM "ControlRule" r USING "ControlChange" c WHERE c."batchId" = 'menu-eight-sections' AND c."kind" = 'REMOVED' AND r."id" = c."before"->>'id';
INSERT INTO "ControlRule" SELECT (jsonb_populate_record(NULL::"ControlRule", c."before")).* FROM "ControlChange" c WHERE c."batchId" = 'menu-eight-sections' AND c."kind" = 'REMOVED';
DELETE FROM "_prisma_migrations" WHERE "migration_name" = '20270112090000_menu_eight_sections';
