pub(crate) const DEBUG_ORIGIN: &str = "http://localhost:3000";
pub(crate) const RELEASE_ORIGIN: &str = "https://fernlife.site";
pub(crate) const TURNSTILE_ORIGIN: &str = "https://challenges.cloudflare.com";

pub(crate) const JS_GLOBAL: &str = "fernDesktop";
pub(crate) const READY_EVENT: &str = "fern-desktop-ready";
pub(crate) const TOKEN_QUERY_KEY: &str = "t";

pub(crate) const START_GOOGLE_PATH: &str = "/desktop/start-google";
pub(crate) const CONNECT_CALENDAR_PATH: &str = "/desktop/connect-calendar";
pub(crate) const OPEN_PATH: &str = "/desktop/open";
pub(crate) const EXCHANGE_PATH: &str = "/api/auth/desktop/exchange";
pub(crate) const HEALTH_PATH: &str = "/api/health";
pub(crate) const FAILURE_MARKER: &str = "/auth?desktop=failed";

pub(crate) const SESSION_COOKIE_NAMES: [&str; 2] = [
    "better-auth.session_token",
    "__Secure-better-auth.session_token",
];
