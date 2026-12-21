DO $$
BEGIN
  EXECUTE format('CREATE ROLE edy LOGIN PASSWORD %L', trim(pg_read_file('/run/secrets/database')));
END
$$;

CREATE TABLE events (
  id bigint PRIMARY KEY GENERATED ALWAYS AS IDENTITY,
  company varchar(8) NOT NULL,
  branch varchar(8) NOT NULL,
  ref varchar(96) NOT NULL,
  kind text NOT NULL CHECK (kind IN ('sale','purchase')),
  cents bigint NOT NULL CHECK (cents BETWEEN 1 AND 9007199254740991),
  created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  retry_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  attempts integer NOT NULL DEFAULT 0,
  confirmed_at timestamptz,
  UNIQUE(company,branch,ref)
);
CREATE INDEX dispatch_pending ON events (retry_at, id) WHERE confirmed_at IS NULL;
GRANT SELECT, INSERT, UPDATE(retry_at,attempts,confirmed_at) ON events TO edy;
