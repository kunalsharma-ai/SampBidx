-- Takes the migration back. Switch trials of SampBidX off in the Master Console first. Clients that started a trial stay as they are.
DROP TABLE IF EXISTS "MasterTrial";
DROP TABLE IF EXISTS "MasterTrialOffer";
