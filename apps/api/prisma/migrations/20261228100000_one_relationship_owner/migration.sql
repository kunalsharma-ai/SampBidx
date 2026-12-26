-- A client has one Business Relationship Owner, and it comes from the directory. Clients could name a user account before
-- (Company.salesOwnerId). Those people join the directory, unless their account or their name is there already.
INSERT INTO "RelationshipOwner" ("id", "tenantId", "name", "nameKey", "userId", "email", "updatedAt")
SELECT DISTINCT ON (u."tenantId", lower(regexp_replace(trim(u."name"), '\s+', ' ', 'g'))) gen_random_uuid()::text, u."tenantId", regexp_replace(trim(u."name"), '\s+', ' ', 'g'), lower(regexp_replace(trim(u."name"), '\s+', ' ', 'g')), u."id", u."email", now()
FROM "User" u
WHERE EXISTS (SELECT 1 FROM "Company" c WHERE c."salesOwnerId" = u."id" AND c."tenantId" = u."tenantId" AND c."relationshipOwnerId" IS NULL)
  AND NOT EXISTS (SELECT 1 FROM "RelationshipOwner" o WHERE o."tenantId" = u."tenantId" AND o."userId" = u."id")
ORDER BY u."tenantId", lower(regexp_replace(trim(u."name"), '\s+', ' ', 'g')), u."createdAt"
ON CONFLICT DO NOTHING;

WITH moved AS (
  UPDATE "Company" c SET "relationshipOwnerId" = o."id"
  FROM "RelationshipOwner" o
  WHERE o."tenantId" = c."tenantId" AND o."userId" = c."salesOwnerId" AND c."relationshipOwnerId" IS NULL
  RETURNING c."id", c."tenantId", o."id" AS owner
)
INSERT INTO "OwnershipChange" ("id", "tenantId", "entityType", "entityId", "shares", "kind", "reason")
SELECT gen_random_uuid()::text, "tenantId", 'CLIENT', "id", jsonb_build_array(jsonb_build_object('ownerId', owner, 'share', 100)), 'FIRST', 'Taken over from the client record' FROM moved;
