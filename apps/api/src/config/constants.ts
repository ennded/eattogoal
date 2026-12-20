export const API_VERSION = '0.0.0';

export const JSON_BODY_LIMIT = '100kb';

export const RATE_LIMIT_WINDOW_MS = 15 * 60 * 1000;
export const RATE_LIMIT_MAX_REQUESTS = 100;

export const DB_CONNECT_RETRY_DELAY_MS = 5000;

// Request-log fields that can carry tokens. They are replaced by LOG_REDACT_CENSOR in every log line.
// (Express lowercases header names.) Request and response bodies are never logged.
export const LOG_REDACT_PATHS = [
  'req.headers.authorization',
  'req.headers.cookie',
  'res.headers["set-cookie"]',
];
export const LOG_REDACT_CENSOR = '[Redacted]';
