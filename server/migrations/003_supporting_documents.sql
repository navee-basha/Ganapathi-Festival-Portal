-- Organisers can add any extra supporting documents, each with its own title.
ALTER TABLE application_documents ADD COLUMN title text;
ALTER TABLE application_documents DROP CONSTRAINT application_documents_kind_check;
ALTER TABLE application_documents ADD CONSTRAINT application_documents_kind_check CHECK (kind IN ('organiser_id','land_permission','site_plan','electrical','fire','other'));
DROP INDEX application_documents_application_id_kind_idx;
CREATE UNIQUE INDEX application_documents_application_id_kind_idx ON application_documents (application_id, kind) WHERE replaced_at IS NULL AND kind <> 'other';
