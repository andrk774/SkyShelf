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
ALTER TABLE accounts ADD COLUMN IF NOT EXISTS storage_group text NOT NULL DEFAULT 'standard'
  CHECK(storage_group IN ('standard','guest','archive'));
ALTER TABLE accounts ADD COLUMN IF NOT EXISTS preferences jsonb NOT NULL DEFAULT '{}'::jsonb;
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
CREATE TABLE IF NOT EXISTS socket_tickets (
 sid uuid PRIMARY KEY REFERENCES sessions ON DELETE CASCADE,
 digest text NOT NULL UNIQUE,
 expires_at timestamptz NOT NULL DEFAULT now()+interval '30 seconds'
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
ALTER TABLE files ADD COLUMN IF NOT EXISTS poster bytea CHECK(octet_length(poster)<=65536);
CREATE INDEX IF NOT EXISTS files_page ON files(owner,created_at DESC,id DESC);
-- History contains opaque IDs only. Missing revisions force a new snapshot.
CREATE TABLE IF NOT EXISTS file_history (
 owner uuid NOT NULL REFERENCES accounts ON DELETE CASCADE,
 revision bigint NOT NULL,
 file_id uuid NOT NULL,
 removed boolean NOT NULL,
 changed_at timestamptz NOT NULL DEFAULT clock_timestamp(),
 PRIMARY KEY (owner,revision)
);
CREATE INDEX IF NOT EXISTS file_history_expiry ON file_history(changed_at);
-- Store the bytes in the same transactional snapshot as the archive.
CREATE TABLE IF NOT EXISTS file_chunks (
 file_id uuid NOT NULL REFERENCES files ON DELETE CASCADE,
 seq integer NOT NULL,
 data bytea NOT NULL,
 PRIMARY KEY(file_id,seq)
);

-- Names and annotations are mutable, the actual sample series remains immutable.
ALTER TABLE flights ADD COLUMN IF NOT EXISTS note text NOT NULL DEFAULT '';
ALTER TABLE flights ADD COLUMN IF NOT EXISTS revision bigint NOT NULL DEFAULT 1;
CREATE TABLE IF NOT EXISTS observers (
 owner uuid NOT NULL,
 flight text NOT NULL,
 viewer uuid NOT NULL REFERENCES accounts ON DELETE CASCADE,
 created_at timestamptz NOT NULL DEFAULT now(),
 expires_at timestamptz NOT NULL,
 PRIMARY KEY(owner,flight,viewer),
 FOREIGN KEY(owner,flight) REFERENCES flights(owner,id) ON DELETE CASCADE,
 CHECK(owner<>viewer)
);
CREATE INDEX IF NOT EXISTS observers_viewer ON observers(viewer);
CREATE TABLE IF NOT EXISTS uploads (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
 owner uuid NOT NULL REFERENCES accounts ON DELETE CASCADE,
 kind text NOT NULL CHECK(kind IN ('firmware','media')),
 name text NOT NULL,
 sha256 text NOT NULL,
 size bigint NOT NULL CHECK(size>0),
 received bigint NOT NULL DEFAULT 0,
 updated_at timestamptz NOT NULL DEFAULT now(),
 UNIQUE(owner,kind,sha256)
);
CREATE TABLE IF NOT EXISTS upload_parts (
 upload_id uuid NOT NULL REFERENCES uploads ON DELETE CASCADE,
 seq integer NOT NULL,
 data bytea NOT NULL,
 PRIMARY KEY(upload_id,seq)
);
CREATE TABLE IF NOT EXISTS backup_checks (
 checked_at timestamptz NOT NULL DEFAULT now(),
 bytes bigint NOT NULL,
 free_bytes bigint NOT NULL,
 flight_count bigint NOT NULL,
 file_count bigint NOT NULL
);

ALTER TABLE invitations ADD COLUMN IF NOT EXISTS invite_id uuid NOT NULL DEFAULT gen_random_uuid();
ALTER TABLE invitations ADD COLUMN IF NOT EXISTS label text NOT NULL DEFAULT '';
CREATE UNIQUE INDEX IF NOT EXISTS invitation_opaque_id ON invitations(invite_id);
CREATE TABLE IF NOT EXISTS access_log (
 id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
 actor uuid NOT NULL REFERENCES accounts ON DELETE CASCADE,
 action text NOT NULL,
 subject text NOT NULL,
 created_at timestamptz NOT NULL DEFAULT now()
);

ALTER TABLE backup_checks ADD COLUMN IF NOT EXISTS restore_s integer;
ALTER TABLE backup_checks ADD COLUMN IF NOT EXISTS dump_name text;
ALTER TABLE backup_checks ADD COLUMN IF NOT EXISTS route_count bigint;
ALTER TABLE observers ADD COLUMN IF NOT EXISTS reason text NOT NULL DEFAULT '';
CREATE TABLE IF NOT EXISTS service_starts (
    started_at timestamptz NOT NULL DEFAULT now()
);
DELETE FROM service_starts WHERE started_at < now() - interval '7 days';
INSERT INTO service_starts DEFAULT VALUES;
ALTER TABLE accounts ADD COLUMN IF NOT EXISTS delete_at timestamptz;
ALTER TABLE accounts ADD COLUMN IF NOT EXISTS device_events bigint NOT NULL DEFAULT 0;
ALTER TABLE sessions ADD COLUMN IF NOT EXISTS new_device boolean NOT NULL DEFAULT false;
ALTER TABLE observers ADD COLUMN IF NOT EXISTS project text NOT NULL DEFAULT '';

ALTER TABLE flights ADD COLUMN IF NOT EXISTS project text NOT NULL DEFAULT '';
CREATE TABLE IF NOT EXISTS handoffs (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
 owner uuid NOT NULL REFERENCES accounts ON DELETE CASCADE,
 recipient uuid NOT NULL REFERENCES accounts ON DELETE CASCADE,
 project text NOT NULL,
 snapshot jsonb NOT NULL,
 expires_at timestamptz NOT NULL DEFAULT now()+interval '24 hours',
 CHECK(owner<>recipient)
);

-- Discoverable WebAuthn credentials. Only public key material is persisted.
CREATE TABLE IF NOT EXISTS passkeys (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
 owner uuid NOT NULL REFERENCES accounts ON DELETE CASCADE,
 origin text NOT NULL,
 credential bytea NOT NULL UNIQUE,
 public_key bytea NOT NULL,
 sign_count bigint NOT NULL CHECK(sign_count >= 0),
 created_at timestamptz NOT NULL DEFAULT now(),
 used_at timestamptz
);
CREATE INDEX IF NOT EXISTS passkeys_owner ON passkeys(owner,origin);
CREATE TABLE IF NOT EXISTS passkey_challenges (
 digest text PRIMARY KEY,
 origin text NOT NULL,
 sid uuid REFERENCES sessions ON DELETE CASCADE,
 expires_at timestamptz NOT NULL DEFAULT now()+interval '90 seconds'
);
CREATE INDEX IF NOT EXISTS passkey_expiry ON passkey_challenges(expires_at);
ALTER TABLE passkey_challenges ADD COLUMN IF NOT EXISTS intent text NOT NULL DEFAULT '';
