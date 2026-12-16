-- Audit records stay append-only. The only removal allowed is the verified archive move,
-- which sets a transaction-local flag after the compressed archive has passed integrity checks.
CREATE OR REPLACE FUNCTION audit_log_immutable() RETURNS trigger AS $$
BEGIN
  IF TG_OP = 'DELETE' AND current_setting('sbx.archive', true) = 'verified' THEN
    RETURN OLD;
  END IF;
  RAISE EXCEPTION 'AuditLog is append-only';
END;
$$ LANGUAGE plpgsql;

-- Archive deletion records are tamper-resistant: never updated or deleted.
CREATE OR REPLACE FUNCTION archive_deletion_immutable() RETURNS trigger AS $$
BEGIN
  RAISE EXCEPTION 'ArchiveDeletion is append-only';
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER archive_deletion_no_change BEFORE UPDATE OR DELETE ON "ArchiveDeletion"
  FOR EACH ROW EXECUTE FUNCTION archive_deletion_immutable();
