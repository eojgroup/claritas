CREATE TABLE user_social_preferences (
    user_id bigint PRIMARY KEY REFERENCES app_user(id) ON DELETE CASCADE,
    bluesky_account_ids text[] NOT NULL,
    updated_at timestamptz NOT NULL DEFAULT now()
);
