-- Removes the Feedback & Suggestions Centre with all submissions, their history and attachments. Nothing else is touched.
DROP TABLE IF EXISTS "FeedbackEntry";
DROP TABLE IF EXISTS "Feedback";
DROP TABLE IF EXISTS "FeedbackTopic";
DROP TABLE IF EXISTS "FeedbackSettings";
DELETE FROM "Attachment" WHERE scope = 'feedback';
