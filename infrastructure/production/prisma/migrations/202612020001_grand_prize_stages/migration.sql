ALTER TABLE event
  ADD COLUMN prize_stage integer NOT NULL DEFAULT 0 CHECK (prize_stage BETWEEN 0 AND 4),
  ADD COLUMN prize_category_zh text,
  ADD COLUMN prize_category_en text,
  ADD CONSTRAINT prize_category_published CHECK (
    prize_stage = 0 OR (prize_category_zh IS NOT NULL AND prize_category_en IS NOT NULL)
  );
