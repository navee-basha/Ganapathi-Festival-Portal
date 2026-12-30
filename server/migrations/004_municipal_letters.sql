-- The municipal office reviews a letter that is filled in from the application.
ALTER TABLE users DROP CONSTRAINT users_role_check;
ALTER TABLE users ADD CONSTRAINT users_role_check CHECK (role IN ('organiser','officer','senior','admin','municipal'));

-- content is a copy of the details at the time of sending, so an approved letter never changes later.
CREATE TABLE municipal_letters (
  id serial PRIMARY KEY,
  application_id int NOT NULL REFERENCES applications(id),
  letter_no text NOT NULL UNIQUE,
  status text NOT NULL DEFAULT 'pending' CHECK (status IN ('pending','approved','rejected','withdrawn')),
  content jsonb NOT NULL,
  remarks text,
  sent_at timestamptz NOT NULL DEFAULT now(),
  decided_at timestamptz,
  decided_by int REFERENCES users(id),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX ON municipal_letters (application_id) WHERE status IN ('pending','approved');
CREATE INDEX ON municipal_letters (status, sent_at);
CREATE TRIGGER touch BEFORE UPDATE ON municipal_letters FOR EACH ROW EXECUTE FUNCTION touch_updated_at();
