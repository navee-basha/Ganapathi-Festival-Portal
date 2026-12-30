-- The electricity company and the fire department review letters in the same way as the municipal office.
ALTER TABLE users DROP CONSTRAINT users_role_check;
ALTER TABLE users ADD CONSTRAINT users_role_check CHECK (role IN ('organiser','officer','senior','admin','municipal','electricity','fire'));

ALTER TABLE municipal_letters RENAME TO office_letters;
ALTER TABLE office_letters ADD COLUMN office text NOT NULL DEFAULT 'municipal' CHECK (office IN ('municipal','electricity','fire'));
ALTER TABLE office_letters ALTER COLUMN office DROP DEFAULT;
DROP INDEX municipal_letters_application_id_idx;
DROP INDEX municipal_letters_status_sent_at_idx;
CREATE UNIQUE INDEX ON office_letters (application_id, office) WHERE status IN ('pending','approved');
CREATE INDEX ON office_letters (office, status, sent_at);
