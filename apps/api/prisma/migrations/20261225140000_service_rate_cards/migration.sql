-- One rate card for each service (focus groups, interviews, translation and so on). Existing cards stay the general survey card.
ALTER TABLE "RateCard" ADD COLUMN "service" TEXT;

-- The new lists of the qualitative bid form, for organisations whose Master Data was filled before. New ones get them from the code.
INSERT INTO "MasterItem" ("id", "tenantId", "list", "value", "valueKey", "origin", "updatedAt")
SELECT gen_random_uuid()::text, t."id", v."list", v."value", lower(v."value"), 'DEFAULT', now()
FROM "Tenant" t CROSS JOIN (VALUES
  ('settings','Online'),
  ('settings','Telephone'),
  ('settings','Central facility'),
  ('settings','At home'),
  ('settings','At work'),
  ('settings','In store'),
  ('recruitment','Included, from our panel'),
  ('recruitment','Included, by local recruiters'),
  ('recruitment','From the client''s list'),
  ('recruitment','Done by the client'),
  ('incentives','Included in the price'),
  ('incentives','Billed at cost'),
  ('incentives','Paid by the client'),
  ('incentives','No incentive'),
  ('deliverables','Audio recordings'),
  ('deliverables','Video recordings'),
  ('deliverables','Transcripts'),
  ('deliverables','Simultaneous translation'),
  ('deliverables','Translated transcripts'),
  ('deliverables','Data file'),
  ('deliverables','Data tables'),
  ('deliverables','Field notes'),
  ('deliverables','Photos'),
  ('deliverables','Topline report'),
  ('deliverables','Full report'),
  ('deliverables','Presentation')
) AS v("list", "value")
WHERE t."masterSeededAt" IS NOT NULL
ON CONFLICT ("tenantId", "list", "valueKey") DO NOTHING;
