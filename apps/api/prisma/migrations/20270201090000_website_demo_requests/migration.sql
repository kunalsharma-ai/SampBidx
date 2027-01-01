-- Demo requests ask for country, industry and a wished date; every enquiry remembers where the visit began.
ALTER TABLE "SiteEnquiry"
  ADD COLUMN "country" TEXT NOT NULL DEFAULT '',
  ADD COLUMN "industry" TEXT NOT NULL DEFAULT '',
  ADD COLUMN "wishDate" TEXT NOT NULL DEFAULT '',
  ADD COLUMN "wishTime" TEXT NOT NULL DEFAULT '',
  ADD COLUMN "timeZone" TEXT NOT NULL DEFAULT '',
  ADD COLUMN "landing" TEXT NOT NULL DEFAULT '',
  ADD COLUMN "source" TEXT NOT NULL DEFAULT '';
