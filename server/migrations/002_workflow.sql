-- Workflow additions: loudspeaker request, complaint priority, incident dispatch and road restrictions.
ALTER TABLE applications ADD COLUMN loudspeaker boolean NOT NULL DEFAULT false;

ALTER TABLE complaints ADD COLUMN priority text NOT NULL DEFAULT 'medium' CHECK (priority IN ('low','medium','high'));
UPDATE complaints SET priority = CASE
  WHEN category IN ('electrical','crowd') OR description ~* 'ambulance|hospital|fire|injur|emergency' THEN 'high'
  WHEN category IN ('cleanliness','other') THEN 'low' ELSE 'medium' END;

ALTER TABLE incidents ADD COLUMN dispatched_at timestamptz, ADD COLUMN dispatched_unit text;

CREATE TABLE road_restrictions (
  id serial PRIMARY KEY,
  name text NOT NULL,
  name_kn text,
  reason text NOT NULL,
  area geography(Polygon,4326) NOT NULL,
  active boolean NOT NULL DEFAULT true,
  created_by int REFERENCES users(id),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX ON road_restrictions USING gist (area);
CREATE TRIGGER touch BEFORE UPDATE ON road_restrictions FOR EACH ROW EXECUTE FUNCTION touch_updated_at();

-- Demo areas. Positions are approximate.
INSERT INTO road_restrictions(name, name_kn, reason, area, active) VALUES
  ('Gandhi Bazaar market street', 'ಗಾಂಧಿ ಬಜಾರ್ ಮಾರುಕಟ್ಟೆ ರಸ್ತೆ', 'Narrow road with many people walking', ST_MakeEnvelope(75.5722,13.9262,75.5740,13.9276,4326)::geography, true),
  ('Demo District Hospital silent zone', 'ಡೆಮೊ ಜಿಲ್ಲಾ ಆಸ್ಪತ್ರೆ ನಿಶ್ಶಬ್ದ ವಲಯ', 'Ambulance road. No halting and no loud sound', ST_MakeEnvelope(75.5690,13.9313,75.5704,13.9327,4326)::geography, true),
  ('Main Bus Stand road work', 'ಮುಖ್ಯ ಬಸ್ ನಿಲ್ದಾಣ ರಸ್ತೆ ಕಾಮಗಾರಿ', 'Road work, only one lane is open', ST_MakeEnvelope(75.5716,13.9312,75.5728,13.9324,4326)::geography, false);
