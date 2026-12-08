#!/usr/bin/env bash
# Cria os papéis de banco usados pela aplicação (somente ambiente local/Docker).
# Em produção os papéis são criados pelo provisionamento (ver docs/deployment).
#   anota_owner  : dono das tabelas, usado apenas para migrations
#   anota_app    : usado pela API em requisições — sujeito a Row Level Security
#   anota_system : usado em fluxos de plataforma sem tenant (login, refresh, convites) — BYPASSRLS, sem DDL
set -euo pipefail
: "${POSTGRES_USER:=postgres}"
: "${APP_DB_NAME:=anota}"
: "${OWNER_PASSWORD:=owner_dev_password}"
: "${APP_PASSWORD:=app_dev_password}"
: "${SYSTEM_PASSWORD:=system_dev_password}"

psql -v ON_ERROR_STOP=1 --username "$POSTGRES_USER" <<SQL
DO \$\$
BEGIN
  IF NOT EXISTS (SELECT FROM pg_roles WHERE rolname = 'anota_owner') THEN
    CREATE ROLE anota_owner LOGIN CREATEROLE PASSWORD '${OWNER_PASSWORD}';
  END IF;
  IF NOT EXISTS (SELECT FROM pg_roles WHERE rolname = 'anota_app') THEN
    CREATE ROLE anota_app LOGIN NOBYPASSRLS PASSWORD '${APP_PASSWORD}';
  END IF;
  IF NOT EXISTS (SELECT FROM pg_roles WHERE rolname = 'anota_system') THEN
    CREATE ROLE anota_system LOGIN BYPASSRLS PASSWORD '${SYSTEM_PASSWORD}';
  END IF;
END
\$\$;
SQL

for db in "${APP_DB_NAME}" "${APP_DB_NAME}_test"; do
  if ! psql --username "$POSTGRES_USER" -tAc "SELECT 1 FROM pg_database WHERE datname='${db}'" | grep -q 1; then
    psql -v ON_ERROR_STOP=1 --username "$POSTGRES_USER" -c "CREATE DATABASE ${db} OWNER anota_owner"
  fi
  psql -v ON_ERROR_STOP=1 --username "$POSTGRES_USER" -d "$db" -c "REVOKE ALL ON SCHEMA public FROM PUBLIC; GRANT ALL ON SCHEMA public TO anota_owner; GRANT USAGE ON SCHEMA public TO anota_app, anota_system;"
done
# Banco "shadow" usado pelo prisma migrate dev
psql --username "$POSTGRES_USER" -tAc "SELECT 1 FROM pg_database WHERE datname='${APP_DB_NAME}_shadow'" | grep -q 1 || \
  psql -v ON_ERROR_STOP=1 --username "$POSTGRES_USER" -c "CREATE DATABASE ${APP_DB_NAME}_shadow OWNER anota_owner"
