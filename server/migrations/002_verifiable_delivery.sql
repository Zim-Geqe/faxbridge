ALTER TABLE deliveries ADD COLUMN verify_code text;
ALTER TABLE deliveries ADD COLUMN ack jsonb;
CREATE UNIQUE INDEX deliveries_verify_code_idx ON deliveries(verify_code) WHERE verify_code IS NOT NULL;
