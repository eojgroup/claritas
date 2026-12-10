CREATE TABLE user_social_source (
  user_id bigint NOT NULL REFERENCES app_user(id) ON DELETE CASCADE,
  account_id text NOT NULL,
  display_name text NOT NULL,
  handle text NOT NULL,
  PRIMARY KEY(user_id,account_id)
);
