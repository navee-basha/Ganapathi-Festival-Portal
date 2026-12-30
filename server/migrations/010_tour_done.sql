-- When this person skipped or finished the website tour. After that it never starts by itself for them.
ALTER TABLE users ADD COLUMN tour_done_at timestamptz;
