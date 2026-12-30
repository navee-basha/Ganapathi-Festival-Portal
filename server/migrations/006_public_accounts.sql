-- People from the public can log in with their name and mobile number, like organisers, and see the problems they reported.
ALTER TABLE users DROP CONSTRAINT users_role_check;
ALTER TABLE users ADD CONSTRAINT users_role_check CHECK (role IN ('organiser','public','officer','senior','admin','municipal','electricity','fire'));
ALTER TABLE users DROP CONSTRAINT users_check;
ALTER TABLE users ADD CONSTRAINT users_check CHECK (
  (role IN ('organiser','public') AND mobile IS NOT NULL AND staff_id IS NULL)
  OR (role NOT IN ('organiser','public') AND staff_id IS NOT NULL AND password_hash IS NOT NULL));

-- One person may have both an organiser and a public account with the same number.
ALTER TABLE users DROP CONSTRAINT users_mobile_key;
ALTER TABLE users ADD CONSTRAINT users_mobile_role_key UNIQUE (mobile, role);
ALTER TABLE otp_codes ADD COLUMN role text NOT NULL DEFAULT 'organiser' CHECK (role IN ('organiser','public'));

-- Empty when the problem was reported without logging in.
ALTER TABLE complaints ADD COLUMN reporter_id int REFERENCES users(id);
CREATE INDEX ON complaints (reporter_id) WHERE reporter_id IS NOT NULL;
