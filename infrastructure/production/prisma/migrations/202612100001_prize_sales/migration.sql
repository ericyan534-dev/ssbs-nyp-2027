CREATE TABLE prize_sales_launch (
  id integer PRIMARY KEY CHECK (id = 1),
  tickets_per_stage integer NOT NULL CHECK (tickets_per_stage > 0),
  launched_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE prize_sale_credits (
  order_id text PRIMARY KEY REFERENCES orders(id),
  tickets integer NOT NULL CHECK (tickets > 0)
);

-- All payment entry points, including the asynchronous reconciliation worker,
-- pass this transition in the same transaction as ticket issuance.
CREATE FUNCTION credit_prize_ticket_sale() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM prize_sales_launch WHERE id = 1) THEN RETURN NEW; END IF;
  INSERT INTO prize_sale_credits(order_id,tickets)
    SELECT NEW.id, count(*)::integer FROM entries
    WHERE order_id = NEW.id AND eligible
      AND EXISTS (SELECT 1 FROM payments WHERE order_id = NEW.id AND provider = NEW.provider AND fen = NEW.fen)
    HAVING count(*) > 0
    ON CONFLICT (order_id) DO NOTHING;
  RETURN NEW;
END;
$$;
CREATE TRIGGER prize_ticket_sale AFTER UPDATE OF status ON orders
  FOR EACH ROW WHEN (OLD.status IS DISTINCT FROM NEW.status AND NEW.status = 'ENTRIES_ISSUED'
    AND NEW.paid IS NOT NULL AND NEW.provider IN ('wechat','alipay','jinshuju'))
  EXECUTE FUNCTION credit_prize_ticket_sale();
