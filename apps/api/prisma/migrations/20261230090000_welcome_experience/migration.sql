-- Welcome Experience. Its settings live in "SystemState"."settings" (key "welcome"), own choices in "User"."preferences", pictures in "Attachment".
-- Every plan and organisation gets the feature, as everybody saw the earlier greeting; the Console and Super Admins can take it away.
UPDATE "Plan" SET "features" = array_append("features", 'welcome_experience') WHERE NOT ('welcome_experience' = ANY("features"));
UPDATE "Tenant" SET "extraFeatures" = array_append("extraFeatures", 'welcome_experience') WHERE "planId" IS NULL AND NOT ('welcome_experience' = ANY("extraFeatures"));
