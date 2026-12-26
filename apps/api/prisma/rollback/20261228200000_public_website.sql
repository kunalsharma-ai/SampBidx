-- Takes the public website out again. Its texts, settings, enquiries and answers to "Was this helpful?" are deleted. Nothing of the application changes.
DELETE FROM "Attachment" WHERE "scope" IN ('site_media', 'site_enquiry');
DROP TABLE IF EXISTS "SiteFeedback", "SiteEntry", "SiteSetting", "SiteEnquiry";
