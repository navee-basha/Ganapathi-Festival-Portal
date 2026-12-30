-- A pandal size that police ask for while they review. Empty when the size is fine.
ALTER TABLE applications
  ADD COLUMN asked_length_ft numeric(6,1) CHECK (asked_length_ft > 0),
  ADD COLUMN asked_width_ft numeric(6,1) CHECK (asked_width_ft > 0),
  ADD CONSTRAINT applications_asked_size_whole CHECK ((asked_length_ft IS NULL) = (asked_width_ft IS NULL));
