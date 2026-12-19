CREATE SCHEMA IF NOT EXISTS natal_solidario;

CREATE TABLE IF NOT EXISTS natal_solidario.rate_limits (
    bucket_key TEXT PRIMARY KEY,
    hits BIGINT NOT NULL DEFAULT 1,
    expires_at TIMESTAMPTZ NOT NULL
);

CREATE INDEX IF NOT EXISTS rate_limits_expiration_idx
ON natal_solidario.rate_limits (expires_at);

CREATE TABLE IF NOT EXISTS natal_solidario.webhook_events (
    event_key TEXT PRIMARY KEY,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    expires_at TIMESTAMPTZ NOT NULL
);

CREATE INDEX IF NOT EXISTS webhook_events_expiration_idx
ON natal_solidario.webhook_events (expires_at);
