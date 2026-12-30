-- Freeze the rendered receipt alongside its text when entries are issued.
ALTER TABLE outbox ADD COLUMN html_body text;
