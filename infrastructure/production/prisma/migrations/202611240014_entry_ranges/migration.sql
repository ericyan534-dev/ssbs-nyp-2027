-- Reserve a contiguous range from the existing serial sequence. Release the
-- allocator before bulk entry inserts, which can then run in parallel.
CREATE FUNCTION reserve_entry_range(quantity integer) RETURNS integer
LANGUAGE plpgsql VOLATILE STRICT AS $$
DECLARE
  entry_sequence regclass := pg_get_serial_sequence('public.entries','id')::regclass;
  first_id bigint;
BEGIN
  IF quantity < 1 THEN
    RAISE EXCEPTION 'Entry quantity must be positive';
  END IF;
  BEGIN
    PERFORM pg_advisory_lock(entry_sequence::oid::bigint);
    first_id := nextval(entry_sequence);
    PERFORM setval(entry_sequence, first_id + quantity - 1, true);
    PERFORM pg_advisory_unlock(entry_sequence::oid::bigint);
  EXCEPTION WHEN OTHERS OR query_canceled OR assert_failure THEN
    PERFORM pg_advisory_unlock(entry_sequence::oid::bigint);
    RAISE;
  END;
  RETURN first_id::integer;
END;
$$;

-- Legacy single-row issuers share the same allocator during rollout.
ALTER TABLE entries ALTER COLUMN id SET DEFAULT reserve_entry_range(1);
