-- Photo taken by the office when it checks the site given by the applicant.
ALTER TABLE office_letters
  ADD COLUMN site_photo_key text,
  ADD COLUMN site_photo_mime text,
  ADD COLUMN site_photo_at timestamptz,
  ADD COLUMN site_photo_by int REFERENCES users(id);
