-- audit_logs is append-only (DPDP audit trail). The only allowed change is a foreign key being set to NULL
-- when its user, customer or loan is deleted (ON DELETE SET NULL). Test-data cleanup can opt out for one
-- transaction with: SET LOCAL app.audit_purge = 'on'
CREATE OR REPLACE FUNCTION audit_logs_append_only() RETURNS trigger AS $$
BEGIN
  IF current_setting('app.audit_purge', true) = 'on' THEN
    RETURN COALESCE(NEW, OLD);
  END IF;
  IF TG_OP = 'DELETE' THEN
    RAISE EXCEPTION 'audit_logs is append-only: rows cannot be deleted';
  END IF;
  IF (to_jsonb(NEW) - ARRAY['userId', 'customerId', 'loanId']) IS DISTINCT FROM (to_jsonb(OLD) - ARRAY['userId', 'customerId', 'loanId'])
     OR (NEW."userId" IS NOT NULL AND NEW."userId" IS DISTINCT FROM OLD."userId")
     OR (NEW."customerId" IS NOT NULL AND NEW."customerId" IS DISTINCT FROM OLD."customerId")
     OR (NEW."loanId" IS NOT NULL AND NEW."loanId" IS DISTINCT FROM OLD."loanId") THEN
    RAISE EXCEPTION 'audit_logs is append-only: rows cannot be changed';
  END IF;
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER audit_logs_append_only
  BEFORE UPDATE OR DELETE ON "audit_logs"
  FOR EACH ROW EXECUTE FUNCTION audit_logs_append_only();
