export const API_VERSION = '0.0.0';

export const JSON_BODY_LIMIT = '100kb';

export const RATE_LIMIT_WINDOW_MS = 15 * 60 * 1000;
/** For each IP address: login, OTP and everything else without a valid login. */
export const RATE_LIMIT_MAX_REQUESTS = 100;
/** For each signed-in user, on any network: about one request every 3 seconds, enough for a lot of swapping and searching. */
export const RATE_LIMIT_MAX_REQUESTS_PER_USER = 300;

export const DB_CONNECT_RETRY_DELAY_MS = 5000;

/** Plans that may wait while another one is made. One more gets "busy, try again". */
export const PLANNER_MAX_WAITING = 5;
/** A plan that takes longer is stopped, and nothing is saved. Time in the line does not count. */
export const PLANNER_TIME_LIMIT_MS = 60_000;

// Request-log fields that can carry tokens. They are replaced by LOG_REDACT_CENSOR in every log line.
// (Express lowercases header names.) Request and response bodies are never logged.
export const LOG_REDACT_PATHS = [
  'req.headers.authorization',
  'req.headers.cookie',
  'res.headers["set-cookie"]',
];
export const LOG_REDACT_CENSOR = '[Redacted]';
// Query values that are one-time secrets (OAuth code and state of the Instamart callback), or that can tell what a user is
// allergic to or avoids (food search). Hidden in logged URLs.
export const LOG_REDACT_QUERY_KEYS = ['code', 'state', 'search', 'ids'];

/** Where the Instamart callback sends the user. Fixed: never taken from the request. */
export const INSTAMART_APP_DEEP_LINK = 'eat2goal://instamart/connected';
