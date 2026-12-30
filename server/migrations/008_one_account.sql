-- A mobile number can register only once, either as an organiser or as a person from the public.
ALTER TABLE users DROP CONSTRAINT users_mobile_role_key;
ALTER TABLE users ADD CONSTRAINT users_mobile_key UNIQUE (mobile);
