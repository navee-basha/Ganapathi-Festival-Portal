CREATE EXTENSION IF NOT EXISTS postgis;

CREATE FUNCTION touch_updated_at() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN NEW.updated_at = now(); RETURN NEW; END $$;

CREATE TABLE police_stations (
  id serial PRIMARY KEY,
  code text NOT NULL UNIQUE,
  name text NOT NULL,
  name_kn text NOT NULL,
  phone text,
  location geography(Point,4326) NOT NULL,
  active boolean NOT NULL DEFAULT true,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX ON police_stations USING gist (location);

-- Helper table: the ward list used by the forms and by complaint routing.
CREATE TABLE wards (
  no int PRIMARY KEY,
  name text NOT NULL,
  name_kn text NOT NULL,
  station_id int NOT NULL REFERENCES police_stations(id),
  center geography(Point,4326) NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX ON wards (station_id);

CREATE TABLE users (
  id serial PRIMARY KEY,
  role text NOT NULL CHECK (role IN ('organiser','officer','senior','admin')),
  name text NOT NULL,
  mobile text UNIQUE,
  staff_id text UNIQUE,
  password_hash text,
  station_id int REFERENCES police_stations(id),
  consent_at timestamptz,
  active boolean NOT NULL DEFAULT true,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CHECK ((role = 'organiser' AND mobile IS NOT NULL AND staff_id IS NULL)
      OR (role <> 'organiser' AND staff_id IS NOT NULL AND password_hash IS NOT NULL)),
  CHECK (role <> 'officer' OR station_id IS NOT NULL)
);
CREATE INDEX ON users (station_id, role);

CREATE TABLE otp_codes (
  id bigserial PRIMARY KEY,
  mobile text NOT NULL,
  name text NOT NULL,
  code_hash text NOT NULL,
  attempts int NOT NULL DEFAULT 0,
  expires_at timestamptz NOT NULL,
  used_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX ON otp_codes (mobile, created_at DESC);

CREATE TABLE sessions (
  id bigserial PRIMARY KEY,
  token_hash text NOT NULL UNIQUE,
  csrf_token text NOT NULL,
  user_id int NOT NULL REFERENCES users(id),
  expires_at timestamptz NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX ON sessions (user_id);

CREATE TABLE settings (
  key text PRIMARY KEY,
  value jsonb NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

-- One row per number series and year. Row locking makes the numbers unique.
CREATE TABLE number_counters (
  kind text NOT NULL,
  year int NOT NULL,
  value int NOT NULL,
  PRIMARY KEY (kind, year)
);

CREATE TABLE immersion_points (
  id serial PRIMARY KEY,
  name text NOT NULL,
  name_kn text NOT NULL,
  location geography(Point,4326) NOT NULL,
  capacity_per_slot int NOT NULL CHECK (capacity_per_slot > 0),
  slot_minutes int NOT NULL DEFAULT 60 CHECK (slot_minutes BETWEEN 15 AND 240),
  open_time time NOT NULL DEFAULT '15:00',
  close_time time NOT NULL DEFAULT '22:00',
  active boolean NOT NULL DEFAULT true,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CHECK (close_time > open_time)
);
CREATE INDEX ON immersion_points USING gist (location);

CREATE TABLE applications (
  id serial PRIMARY KEY,
  application_no text UNIQUE,
  festival_year int NOT NULL,
  organiser_id int NOT NULL REFERENCES users(id),
  station_id int REFERENCES police_stations(id),
  ward_no int REFERENCES wards(no),
  status text NOT NULL DEFAULT 'draft' CHECK (status IN ('draft','pending','changes_needed','approved','rejected')),
  step int NOT NULL DEFAULT 1 CHECK (step BETWEEN 1 AND 4),
  samiti_name text,
  pandal_name text,
  address text,
  length_ft numeric(6,1) CHECK (length_ft > 0),
  width_ft numeric(6,1) CHECK (width_ft > 0),
  idol_height_ft numeric(5,1) CHECK (idol_height_ft > 0),
  start_date date,
  end_date date,
  open_time time,
  close_time time,
  expected_crowd int CHECK (expected_crowd > 0),
  open_space_sqm numeric(10,1) CHECK (open_space_sqm > 0),
  location geography(Point,4326),
  immersion_point_id int REFERENCES immersion_points(id),
  immersion_at timestamptz,
  remarks text,
  submitted_at timestamptz,
  decided_at timestamptz,
  decided_by int REFERENCES users(id),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CHECK (end_date >= start_date),
  CHECK (status = 'draft' OR (application_no IS NOT NULL AND station_id IS NOT NULL AND location IS NOT NULL))
);
CREATE INDEX ON applications USING gist (location);
CREATE INDEX ON applications (festival_year, status);
CREATE INDEX ON applications (station_id, status);
CREATE INDEX ON applications (organiser_id);
CREATE INDEX ON applications (immersion_point_id, immersion_at);

CREATE TABLE application_documents (
  id serial PRIMARY KEY,
  application_id int NOT NULL REFERENCES applications(id),
  kind text NOT NULL CHECK (kind IN ('organiser_id','land_permission','site_plan','electrical','fire')),
  storage_key text NOT NULL UNIQUE,
  original_name text NOT NULL,
  mime text NOT NULL,
  size_bytes int NOT NULL,
  uploaded_by int NOT NULL REFERENCES users(id),
  replaced_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX ON application_documents (application_id, kind) WHERE replaced_at IS NULL;

CREATE TABLE location_verifications (
  id serial PRIMARY KEY,
  application_id int NOT NULL REFERENCES applications(id),
  officer_id int NOT NULL REFERENCES users(id),
  location geography(Point,4326) NOT NULL,
  position_source text NOT NULL CHECK (position_source IN ('gps','manual')),
  accuracy_m numeric(8,1),
  distance_m numeric(10,1) NOT NULL,
  photo_key text NOT NULL,
  photo_mime text NOT NULL,
  note text,
  verified_at timestamptz NOT NULL DEFAULT now(),
  cancelled_at timestamptz,
  cancel_reason text,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX ON location_verifications USING gist (location);
CREATE UNIQUE INDEX ON location_verifications (application_id) WHERE cancelled_at IS NULL;

CREATE TABLE permits (
  id serial PRIMARY KEY,
  permit_no text NOT NULL UNIQUE,
  application_id int NOT NULL UNIQUE REFERENCES applications(id),
  festival_year int NOT NULL,
  token text NOT NULL UNIQUE,
  valid_from date NOT NULL,
  valid_to date NOT NULL,
  issued_by int NOT NULL REFERENCES users(id),
  issued_at timestamptz NOT NULL DEFAULT now(),
  cancelled_at timestamptz,
  cancelled_by int REFERENCES users(id),
  cancel_reason text,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE procession_routes (
  id serial PRIMARY KEY,
  application_id int NOT NULL UNIQUE REFERENCES applications(id),
  festival_year int NOT NULL,
  station_id int NOT NULL REFERENCES police_stations(id),
  status text NOT NULL DEFAULT 'draft' CHECK (status IN ('draft','pending','changes_needed','approved')),
  path geography(LineString,4326) NOT NULL,
  alternative_path geography(LineString,4326),
  alternative_note text,
  start_at timestamptz NOT NULL,
  remarks text,
  submitted_at timestamptz,
  decided_at timestamptz,
  decided_by int REFERENCES users(id),
  progress text NOT NULL DEFAULT 'not_started' CHECK (progress IN ('not_started','moving','halted','completed')),
  progress_location geography(Point,4326),
  progress_note text,
  progress_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX ON procession_routes USING gist (path);
CREATE INDEX ON procession_routes USING gist (alternative_path);
CREATE INDEX ON procession_routes (festival_year, station_id, status);

CREATE TABLE route_stops (
  id serial PRIMARY KEY,
  route_id int NOT NULL REFERENCES procession_routes(id) ON DELETE CASCADE,
  seq int NOT NULL,
  name text NOT NULL,
  location geography(Point,4326) NOT NULL,
  arrive_at timestamptz NOT NULL,
  halt_minutes int NOT NULL DEFAULT 0 CHECK (halt_minutes BETWEEN 0 AND 120),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (route_id, seq)
);
CREATE INDEX ON route_stops USING gist (location);

CREATE TABLE inspections (
  id serial PRIMARY KEY,
  application_id int NOT NULL REFERENCES applications(id),
  festival_year int NOT NULL,
  station_id int NOT NULL REFERENCES police_stations(id),
  officer_id int NOT NULL REFERENCES users(id),
  status text NOT NULL DEFAULT 'in_progress' CHECK (status IN ('in_progress','changes_needed','proof_submitted','passed','failed')),
  notes text,
  photo_key text,
  photo_mime text,
  location geography(Point,4326),
  inspected_at timestamptz,
  decided_at timestamptz,
  decided_by int REFERENCES users(id),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX ON inspections USING gist (location);
CREATE INDEX ON inspections (festival_year, station_id, status);
CREATE INDEX ON inspections (application_id);

CREATE TABLE inspection_items (
  id serial PRIMARY KEY,
  inspection_id int NOT NULL REFERENCES inspections(id),
  checklist text NOT NULL CHECK (checklist IN ('electrical','fire','structural','crowd')),
  item_key text NOT NULL,
  ok boolean NOT NULL DEFAULT false,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (inspection_id, item_key)
);

CREATE TABLE corrective_actions (
  id serial PRIMARY KEY,
  inspection_id int NOT NULL REFERENCES inspections(id),
  description text NOT NULL,
  deadline timestamptz NOT NULL,
  status text NOT NULL DEFAULT 'open' CHECK (status IN ('open','proof_submitted','accepted','returned')),
  proof_key text,
  proof_mime text,
  proof_note text,
  proof_at timestamptz,
  decision_note text,
  decided_at timestamptz,
  decided_by int REFERENCES users(id),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX ON corrective_actions (inspection_id);

CREATE TABLE complaints (
  id serial PRIMARY KEY,
  complaint_no text NOT NULL UNIQUE,
  tracking_hash text NOT NULL,
  festival_year int NOT NULL,
  category text NOT NULL CHECK (category IN ('noise','traffic','electrical','unpermitted','route','crowd','cleanliness','other')),
  suggested_category text NOT NULL,
  description text NOT NULL,
  landmark text,
  ward_no int REFERENCES wards(no),
  mobile text,
  location geography(Point,4326) NOT NULL,
  station_id int NOT NULL REFERENCES police_stations(id),
  application_id int REFERENCES applications(id),
  assigned_to int REFERENCES users(id),
  status text NOT NULL DEFAULT 'new' CHECK (status IN ('new','assigned','in_progress','closed')),
  photo_key text,
  photo_mime text,
  closed_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX ON complaints USING gist (location);
CREATE INDEX ON complaints (festival_year, station_id, status);
CREATE INDEX ON complaints (assigned_to);

CREATE TABLE complaint_updates (
  id serial PRIMARY KEY,
  complaint_id int NOT NULL REFERENCES complaints(id),
  user_id int REFERENCES users(id),
  status text NOT NULL,
  message text,
  is_public boolean NOT NULL DEFAULT false,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX ON complaint_updates (complaint_id, created_at);

CREATE TABLE incidents (
  id serial PRIMARY KEY,
  incident_no text NOT NULL UNIQUE,
  festival_year int NOT NULL,
  kind text NOT NULL CHECK (kind IN ('fire','medical','crowd','electrical','law_order','traffic','other')),
  severity text NOT NULL CHECK (severity IN ('low','medium','high')),
  title text NOT NULL,
  description text,
  location geography(Point,4326) NOT NULL,
  station_id int NOT NULL REFERENCES police_stations(id),
  alert_station_ids int[] NOT NULL DEFAULT '{}',
  status text NOT NULL DEFAULT 'open' CHECK (status IN ('open','closed')),
  updates jsonb NOT NULL DEFAULT '[]',
  created_by int NOT NULL REFERENCES users(id),
  closed_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX ON incidents USING gist (location);
CREATE INDEX ON incidents (festival_year, station_id, status);

CREATE TABLE notifications (
  id bigserial PRIMARY KEY,
  user_id int NOT NULL REFERENCES users(id),
  type text NOT NULL,
  params jsonb NOT NULL DEFAULT '{}',
  link text,
  read_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX ON notifications (user_id, created_at DESC);

CREATE TABLE important_places (
  id serial PRIMARY KEY,
  kind text NOT NULL CHECK (kind IN ('school','hospital','religious','busy_point')),
  name text NOT NULL,
  name_kn text NOT NULL,
  location geography(Point,4326) NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX ON important_places USING gist (location);

CREATE TABLE audit_logs (
  id bigserial PRIMARY KEY,
  user_id int REFERENCES users(id),
  action text NOT NULL,
  entity text NOT NULL,
  entity_id int,
  old_value jsonb,
  new_value jsonb,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX ON audit_logs (entity, entity_id);
CREATE INDEX ON audit_logs (created_at DESC);

-- Past decisions can never be edited or removed.
CREATE FUNCTION audit_is_append_only() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN RAISE EXCEPTION 'audit_logs is append-only'; END $$;
CREATE TRIGGER audit_append_only BEFORE UPDATE OR DELETE ON audit_logs FOR EACH ROW EXECUTE FUNCTION audit_is_append_only();

DO $$ DECLARE t text; BEGIN
  FOREACH t IN ARRAY ARRAY['police_stations','wards','users','otp_codes','sessions','settings','immersion_points','applications','application_documents','location_verifications','permits','procession_routes','route_stops','inspections','inspection_items','corrective_actions','complaints','complaint_updates','incidents','notifications','important_places'] LOOP
    EXECUTE format('CREATE TRIGGER touch BEFORE UPDATE ON %I FOR EACH ROW EXECUTE FUNCTION touch_updated_at()', t);
  END LOOP; END $$;
