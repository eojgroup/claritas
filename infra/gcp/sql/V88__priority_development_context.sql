-- Interpretations stay separate from canonical evidence and correlation scores.
CREATE TABLE intelligence_event_explanation (
  event_id uuid PRIMARY KEY REFERENCES intelligence_event(id) ON DELETE CASCADE,
  fingerprint text NOT NULL,
  status text NOT NULL CHECK (status IN ('generated','unavailable')),
  explanation jsonb,
  provider text,
  model text,
  generated_at timestamptz NOT NULL DEFAULT now(),
  expires_at timestamptz NOT NULL,
  error_code text
);
CREATE TABLE intelligence_explanation_usage (
  usage_date date PRIMARY KEY,
  request_count integer NOT NULL CHECK (request_count >= 0),
  updated_at timestamptz NOT NULL DEFAULT now()
);
