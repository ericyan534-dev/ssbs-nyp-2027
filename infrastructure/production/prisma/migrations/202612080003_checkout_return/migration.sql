ALTER TABLE orders ADD COLUMN hosted_id text REFERENCES hosted_checkouts(id);
CREATE INDEX orders_hosted_id ON orders(hosted_id) WHERE hosted_id IS NOT NULL;
