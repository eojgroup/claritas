-- Additive rollout: retain all existing identities, sessions and entitlements.
ALTER TABLE auth_identity ADD COLUMN IF NOT EXISTS disconnected_at timestamptz;
ALTER TABLE auth_session ADD COLUMN IF NOT EXISTS oidc_id_token text;
CREATE TABLE auth_connect_intent (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id bigint NOT NULL REFERENCES app_user(id),
  session_id bigint NOT NULL REFERENCES auth_session(id),
  provider text NOT NULL CHECK(provider IN ('google','apple','microsoft')),
  ticket_hash text NOT NULL UNIQUE,
  redirect_url text NOT NULL,
  native_code_challenge text,
  candidate_user_id bigint REFERENCES app_user(id),
  claims jsonb,
  created_at timestamptz NOT NULL DEFAULT now(),
  expires_at timestamptz NOT NULL DEFAULT now()+interval '10 minutes',
  started_at timestamptz,
  verified_at timestamptz,
  client_verified_at timestamptz,
  completed_at timestamptz
);
CREATE INDEX auth_connect_intent_owner_idx ON auth_connect_intent(user_id,session_id,expires_at);
ALTER TABLE auth_state ADD COLUMN IF NOT EXISTS connect_intent_id uuid REFERENCES auth_connect_intent(id) ON DELETE CASCADE;
ALTER TABLE auth_native_handoff ADD COLUMN IF NOT EXISTS connect_intent_id uuid REFERENCES auth_connect_intent(id) ON DELETE CASCADE;
ALTER TABLE auth_native_handoff ADD COLUMN IF NOT EXISTS oidc_id_token text;
