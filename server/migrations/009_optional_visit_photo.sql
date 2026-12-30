-- Police may verify a place with only their GPS position. The photo is optional.
ALTER TABLE location_verifications
  ALTER COLUMN photo_key DROP NOT NULL,
  ALTER COLUMN photo_mime DROP NOT NULL,
  ADD CONSTRAINT location_verifications_photo_whole CHECK ((photo_key IS NULL) = (photo_mime IS NULL));
