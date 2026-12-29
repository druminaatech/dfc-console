-- One transfer can pay several EMIs of one customer, so the ID is no longer unique across all payments.
-- The EMI service still refuses it on the same EMI or for another customer.
DROP INDEX "payments_transactionId_key";

CREATE INDEX "payments_transactionId_idx" ON "payments"("transactionId");
