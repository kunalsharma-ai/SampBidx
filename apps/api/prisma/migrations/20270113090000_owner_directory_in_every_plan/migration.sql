-- Every bid form asks for a person of the Relationship Owner Directory, so the directory needs bids and no longer the whole Revenue & Performance Hub.
-- One entry of the feature list changes. No record of an organisation is touched. A dependency somebody changed in the Console stays.
UPDATE "Feature" SET "dependsOn" = ARRAY['rfqs'] WHERE "key" = 'rp_owners' AND "dependsOn" = ARRAY['rp'];
