#!/bin/sh
# Only called by the official postgres image on an empty volume.
set -eu
psql -X -v ON_ERROR_STOP=1 -U "$POSTGRES_USER" -d postgres <<'SQL'
\getenv app_secret SKY_PASSWORD
CREATE ROLE skyshelf WITH LOGIN CREATEDB NOSUPERUSER NOCREATEROLE PASSWORD :'app_secret';
CREATE DATABASE skyshelf OWNER skyshelf;
SQL
