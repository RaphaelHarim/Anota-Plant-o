-- =====================================================================
-- Segurança do banco: papéis, privilégios mínimos, Row Level Security,
-- imutabilidade de registros históricos e constraints de domínio.
-- Ver docs/database/02-modelagem.md §4.1.
-- =====================================================================

-- Papéis de runtime (em ambientes provisionados já existem com LOGIN; aqui só garantimos a existência).
DO $$
BEGIN
  IF NOT EXISTS (SELECT FROM pg_roles WHERE rolname = 'anota_app') THEN
    CREATE ROLE anota_app NOLOGIN NOBYPASSRLS;
  END IF;
  IF NOT EXISTS (SELECT FROM pg_roles WHERE rolname = 'anota_system') THEN
    CREATE ROLE anota_system NOLOGIN BYPASSRLS;
  END IF;
END
$$;

GRANT USAGE ON SCHEMA public TO anota_app, anota_system;

-- ---------------------------------------------------------------------
-- Contexto da requisição (definido com SET LOCAL dentro de cada transação)
-- ---------------------------------------------------------------------
CREATE OR REPLACE FUNCTION app_current_org() RETURNS uuid
  LANGUAGE sql STABLE AS $$ SELECT NULLIF(current_setting('app.org_id', true), '')::uuid $$;

CREATE OR REPLACE FUNCTION app_current_user() RETURNS uuid
  LANGUAGE sql STABLE AS $$ SELECT NULLIF(current_setting('app.user_id', true), '')::uuid $$;

GRANT EXECUTE ON FUNCTION app_current_org(), app_current_user() TO anota_app, anota_system;

-- ---------------------------------------------------------------------
-- Privilégios (mínimo necessário)
-- ---------------------------------------------------------------------
-- Inclui _prisma_migrations: papéis de runtime não enxergam o histórico de migrations.
REVOKE ALL ON ALL TABLES IN SCHEMA public FROM anota_app, anota_system;

-- Catálogo global de papéis e permissões: somente leitura em runtime.
GRANT SELECT ON roles, permissions, role_permissions TO anota_app, anota_system;

-- Tabelas de tenant acessadas pela API com RLS.
GRANT SELECT, UPDATE ON organizations TO anota_app;
GRANT SELECT, UPDATE ON users TO anota_app;
GRANT SELECT, INSERT, UPDATE ON memberships TO anota_app;
GRANT SELECT, INSERT, UPDATE ON invitations TO anota_app;
GRANT SELECT, UPDATE ON sessions TO anota_app;
GRANT SELECT, INSERT ON commercial_terms TO anota_app;   -- imutável: sem UPDATE/DELETE
GRANT SELECT, INSERT ON audit_logs TO anota_app;         -- append-only
GRANT SELECT ON consents TO anota_app;
-- refresh_tokens e password_resets: inacessíveis ao papel da aplicação.

-- Papel de sistema: fluxos sem tenant (login, refresh, convites, recuperação de senha, bootstrap).
GRANT SELECT, INSERT, UPDATE ON organizations, users, memberships, invitations, sessions,
  refresh_tokens, password_resets, consents TO anota_system;
GRANT SELECT, INSERT ON commercial_terms, audit_logs TO anota_system;


-- ---------------------------------------------------------------------
-- Row Level Security
-- ---------------------------------------------------------------------
ALTER TABLE organizations    ENABLE ROW LEVEL SECURITY;
ALTER TABLE organizations    FORCE  ROW LEVEL SECURITY;
ALTER TABLE users            ENABLE ROW LEVEL SECURITY;
ALTER TABLE users            FORCE  ROW LEVEL SECURITY;
ALTER TABLE memberships      ENABLE ROW LEVEL SECURITY;
ALTER TABLE memberships      FORCE  ROW LEVEL SECURITY;
ALTER TABLE invitations      ENABLE ROW LEVEL SECURITY;
ALTER TABLE invitations      FORCE  ROW LEVEL SECURITY;
ALTER TABLE sessions         ENABLE ROW LEVEL SECURITY;
ALTER TABLE sessions         FORCE  ROW LEVEL SECURITY;
ALTER TABLE refresh_tokens   ENABLE ROW LEVEL SECURITY;
ALTER TABLE refresh_tokens   FORCE  ROW LEVEL SECURITY;
ALTER TABLE password_resets  ENABLE ROW LEVEL SECURITY;
ALTER TABLE password_resets  FORCE  ROW LEVEL SECURITY;
ALTER TABLE commercial_terms ENABLE ROW LEVEL SECURITY;
ALTER TABLE commercial_terms FORCE  ROW LEVEL SECURITY;
ALTER TABLE audit_logs       ENABLE ROW LEVEL SECURITY;
ALTER TABLE audit_logs       FORCE  ROW LEVEL SECURITY;
ALTER TABLE consents         ENABLE ROW LEVEL SECURITY;
ALTER TABLE consents         FORCE  ROW LEVEL SECURITY;

CREATE POLICY tenant_isolation ON organizations TO anota_app
  USING (id = app_current_org()) WITH CHECK (id = app_current_org());

CREATE POLICY tenant_isolation ON memberships TO anota_app
  USING (organization_id = app_current_org()) WITH CHECK (organization_id = app_current_org());

CREATE POLICY tenant_isolation ON invitations TO anota_app
  USING (organization_id = app_current_org()) WITH CHECK (organization_id = app_current_org());

CREATE POLICY tenant_isolation ON sessions TO anota_app
  USING (organization_id = app_current_org()) WITH CHECK (organization_id = app_current_org());

CREATE POLICY tenant_isolation ON commercial_terms TO anota_app
  USING (organization_id = app_current_org()) WITH CHECK (organization_id = app_current_org());

CREATE POLICY tenant_isolation ON audit_logs TO anota_app
  USING (organization_id = app_current_org()) WITH CHECK (organization_id = app_current_org());

-- Usuários são globais: visíveis apenas o próprio usuário e membros da organização ativa.
CREATE POLICY tenant_isolation ON users TO anota_app
  USING (
    id = app_current_user()
    OR EXISTS (
      SELECT 1 FROM memberships m
      WHERE m.user_id = users.id AND m.organization_id = app_current_org()
    )
  );

CREATE POLICY own_consents ON consents TO anota_app
  USING (user_id = app_current_user());
-- refresh_tokens e password_resets: RLS ativo e nenhuma política para anota_app => nenhuma linha.

-- ---------------------------------------------------------------------
-- Imutabilidade de registros históricos
-- ---------------------------------------------------------------------
CREATE OR REPLACE FUNCTION forbid_mutation() RETURNS trigger
  LANGUAGE plpgsql AS $$
BEGIN
  RAISE EXCEPTION 'Tabela % é imutável: % não permitido', TG_TABLE_NAME, TG_OP
    USING ERRCODE = 'insufficient_privilege';
END
$$;

CREATE TRIGGER audit_logs_append_only BEFORE UPDATE OR DELETE ON audit_logs
  FOR EACH ROW EXECUTE FUNCTION forbid_mutation();

CREATE TRIGGER commercial_terms_immutable BEFORE UPDATE OR DELETE ON commercial_terms
  FOR EACH ROW EXECUTE FUNCTION forbid_mutation();

-- ---------------------------------------------------------------------
-- Constraints de domínio
-- ---------------------------------------------------------------------
ALTER TABLE users       ADD CONSTRAINT users_email_lowercase CHECK (email = lower(email));
ALTER TABLE invitations ADD CONSTRAINT invitations_email_lowercase CHECK (email = lower(email));
ALTER TABLE organizations ADD CONSTRAINT organizations_slug_format CHECK (slug ~ '^[a-z0-9]+(-[a-z0-9]+)*$');

ALTER TABLE commercial_terms
  ADD CONSTRAINT ct_version_positive        CHECK (version >= 1),
  ADD CONSTRAINT ct_duration_positive       CHECK (project_duration_months >= 1),
  ADD CONSTRAINT ct_creators_positive       CHECK (creators_per_month >= 1),
  ADD CONSTRAINT ct_actions_positive        CHECK (actions_per_creator_per_month >= 1),
  ADD CONSTRAINT ct_goal_positive           CHECK (subscription_goal >= 1),
  ADD CONSTRAINT ct_management_fee_nonneg   CHECK (management_fee_cents >= 0),
  ADD CONSTRAINT ct_fee_per_action_nonneg   CHECK (fee_per_action_cents >= 0),
  ADD CONSTRAINT ct_commission_rate_range   CHECK (commission_rate_bps BETWEEN 0 AND 10000),
  ADD CONSTRAINT ct_renewal_months_nonneg   CHECK (commission_renewal_months >= 0),
  ADD CONSTRAINT ct_attribution_window_pos  CHECK (attribution_window_days >= 1),
  ADD CONSTRAINT ct_hold_days_nonneg        CHECK (commission_hold_days >= 0),
  ADD CONSTRAINT ct_currency_brl            CHECK (currency = 'BRL'),
  ADD CONSTRAINT ct_project_start_first_day CHECK (EXTRACT(DAY FROM project_start_month) = 1);

ALTER TABLE sessions ADD CONSTRAINT sessions_expiry_order CHECK (expires_at <= absolute_expires_at);
ALTER TABLE invitations ADD CONSTRAINT invitations_accepted_consistency
  CHECK ((status = 'ACCEPTED') = (accepted_at IS NOT NULL));
