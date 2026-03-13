-- init-db.sql
-- Database initialization script for the multi-tenant bulkhead API

CREATE TABLE IF NOT EXISTS tenant_data (
    id          SERIAL PRIMARY KEY,
    tier        VARCHAR(20) NOT NULL,
    payload     JSONB NOT NULL,
    created_at  TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP
);

-- Seed data for each tier
INSERT INTO tenant_data (tier, payload) VALUES
    ('free',       '{"message": "Free tier data point 1",       "feature": "basic"}'),
    ('free',       '{"message": "Free tier data point 2",       "feature": "basic"}'),
    ('free',       '{"message": "Free tier data point 3",       "feature": "basic"}'),
    ('pro',        '{"message": "Pro tier data point 1",        "feature": "advanced"}'),
    ('pro',        '{"message": "Pro tier data point 2",        "feature": "advanced"}'),
    ('pro',        '{"message": "Pro tier data point 3",        "feature": "advanced"}'),
    ('enterprise', '{"message": "Enterprise tier data point 1", "feature": "premium"}'),
    ('enterprise', '{"message": "Enterprise tier data point 2", "feature": "premium"}'),
    ('enterprise', '{"message": "Enterprise tier data point 3", "feature": "premium"}');
