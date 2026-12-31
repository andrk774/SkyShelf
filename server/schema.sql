-- Whole schema fits in one transaction. Every object is owned by one account.
CREATE TABLE IF NOT EXISTS accounts (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
 username text NOT NULL UNIQUE,
 password_hash text NOT NULL,
 admin boolean NOT NULL DEFAULT false,
 active boolean NOT NULL DEFAULT true,
 created_at timestamptz NOT NULL DEFAULT now(),
 flights bigint NOT NULL DEFAULT 0,
 files bigint NOT NULL DEFAULT 0,
 routes bigint NOT NULL DEFAULT 0,
 users bigint NOT NULL DEFAULT 0
);
CREATE TABLE IF NOT EXISTS invitations (
 digest text PRIMARY KEY,
 expires_at timestamptz NOT NULL
);
CREATE TABLE IF NOT EXISTS sessions (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
 owner uuid NOT NULL REFERENCES accounts ON DELETE CASCADE,
 digest text NOT NULL UNIQUE,
 device text NOT NULL,
 created_at timestamptz NOT NULL DEFAULT now(),
 expires_at timestamptz NOT NULL DEFAULT now()+interval '14 days'
);
CREATE INDEX IF NOT EXISTS sessions_owner ON sessions(owner);
CREATE TABLE IF NOT EXISTS flights (
 owner uuid NOT NULL REFERENCES accounts ON DELETE CASCADE,
 id text NOT NULL,
 created_at timestamptz NOT NULL DEFAULT now(),
 name text NOT NULL,
 stats jsonb NOT NULL,
 samples jsonb NOT NULL,
 PRIMARY KEY (owner,id)
);
CREATE TABLE IF NOT EXISTS routes (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
 owner uuid NOT NULL REFERENCES accounts ON DELETE CASCADE,
 created_at timestamptz NOT NULL DEFAULT now(),
 name text NOT NULL,
 points jsonb NOT NULL
);
CREATE INDEX IF NOT EXISTS routes_owner ON routes(owner,created_at);
CREATE TABLE IF NOT EXISTS files (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
 owner uuid NOT NULL REFERENCES accounts ON DELETE CASCADE,
 created_at timestamptz NOT NULL DEFAULT now(),
 name text NOT NULL,
 kind text NOT NULL CHECK(kind IN ('media','firmware')),
 mime text NOT NULL,
 size bigint NOT NULL CHECK(size>0),
 sha256 text NOT NULL,
 UNIQUE(owner,kind,sha256)
);
-- Store the bytes in the same transactional snapshot as the archive.
CREATE TABLE IF NOT EXISTS file_chunks (
 file_id uuid NOT NULL REFERENCES files ON DELETE CASCADE,
 seq integer NOT NULL,
 data bytea NOT NULL,
 PRIMARY KEY(file_id,seq)
);
