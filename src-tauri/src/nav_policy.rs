use crate::consts::TURNSTILE_ORIGIN;
use crate::sentinel::{self, SentinelAction};
use url::Url;

#[derive(Debug, PartialEq, Eq)]
pub(crate) enum NavDecision {
    Allow,
    Cancel,
    Sentinel(SentinelAction),
}

/// One rule for every navigation, from a click or an iframe: allow the configured origin, the Turnstile origin, the empty `about:blank`/`about:srcdoc` frames and the offline page; cancel the rest.
/// A sentinel path on the configured origin never loads: it is acted on (with the right token) or cancelled.
pub(crate) fn decide(url: &Url, origin: &Url, current_token: Option<&str>, is_offline_page: impl Fn(&Url) -> bool) -> NavDecision {
    let same_origin = sentinel::same_origin(url, origin);
    // A sentinel path is never allowed to load, on any origin; `parse` rejects every origin but Fern's own.
    if sentinel::is_sentinel_path(url.path()) {
        return match sentinel::parse(url, origin, current_token) {
            Some(action) => NavDecision::Sentinel(action),
            None => NavDecision::Cancel,
        };
    }
    if same_origin || is_turnstile(url) || is_empty_frame(url) || is_offline_page(url) {
        NavDecision::Allow
    } else {
        NavDecision::Cancel
    }
}

/// The two built-in empty documents. They load nothing from the network, and widgets such as Turnstile build their frames from them.
fn is_empty_frame(url: &Url) -> bool {
    matches!(url.as_str(), "about:blank" | "about:srcdoc")
}

fn is_turnstile(url: &Url) -> bool {
    Url::parse(TURNSTILE_ORIGIN).is_ok_and(|turnstile| sentinel::same_origin(url, &turnstile))
}

#[cfg(test)]
mod tests {
    use super::*;

    fn origin() -> Url {
        Url::parse("https://fernlife.site").unwrap()
    }
    fn u(s: &str) -> Url {
        Url::parse(s).unwrap()
    }
    fn decide_plain(url: &str) -> NavDecision {
        decide(&u(url), &origin(), Some("TOK"), |_| false)
    }

    #[test]
    fn the_configured_origin_is_allowed() {
        for url in ["https://fernlife.site/", "https://fernlife.site/today", "https://fernlife.site/auth?next=%2Ftoday", "https://fernlife.site/api/auth/callback/google?code=1"] {
            assert_eq!(decide_plain(url), NavDecision::Allow, "{url}");
        }
    }

    #[test]
    fn the_turnstile_origin_is_allowed() {
        assert_eq!(decide_plain("https://challenges.cloudflare.com/cdn-cgi/challenge-platform/h/b/turnstile/if/x"), NavDecision::Allow);
    }

    #[test]
    fn the_offline_page_is_allowed_only_through_the_closure() {
        let offline = |url: &Url| url.scheme() == "fern-offline";
        assert_eq!(decide(&u("fern-offline://localhost/index.html"), &origin(), None, offline), NavDecision::Allow);
        assert_eq!(decide(&u("fern-offline://localhost/index.html"), &origin(), None, |_| false), NavDecision::Cancel);
    }

    #[test]
    fn every_other_url_is_cancelled() {
        for url in [
            "https://example.com/", "http://fernlife.site/today", "https://fernlife.site:8443/today", "https://sub.fernlife.site/", "https://fernlife.site.evil.example/",
            "https://evil.example/@fernlife.site", "https://challenges.cloudflare.com.evil.example/", "http://challenges.cloudflare.com/", "file:///etc/passwd", "data:text/html,hi",
            "javascript:alert(1)", "about:config", "about:blank?x=1", "about:blank#x", "about:srcdoc?x=1", "ftp://fernlife.site/x", "fern://auth?code=a&state=b", "tauri://localhost/index.html", "blob:https://fernlife.site/uuid",
        ] {
            assert_eq!(decide_plain(url), NavDecision::Cancel, "{url}");
        }
    }

    #[test]
    fn the_empty_frames_embedded_widgets_are_built_from_are_allowed() {
        // Turnstile builds its challenge from about:blank and about:srcdoc frames; cancelling them leaves it stuck on error 300031.
        for url in ["about:blank", "about:srcdoc"] {
            assert_eq!(decide_plain(url), NavDecision::Allow, "{url}");
        }
    }

    #[test]
    fn a_sentinel_with_the_right_token_returns_its_action_and_never_allows() {
        assert_eq!(decide_plain("https://fernlife.site/desktop/start-google?t=TOK"), NavDecision::Sentinel(SentinelAction::StartGoogle));
        assert_eq!(
            decide_plain("https://fernlife.site/desktop/open?url=https%3A%2F%2Fexample.com&t=TOK"),
            NavDecision::Sentinel(SentinelAction::Open { url: u("https://example.com") })
        );
    }

    #[test]
    fn a_sentinel_without_a_good_token_is_cancelled_not_allowed() {
        for url in ["https://fernlife.site/desktop/start-google", "https://fernlife.site/desktop/start-google?t=", "https://fernlife.site/desktop/start-google?t=BAD", "https://fernlife.site/desktop/connect-calendar?t=TOK", "https://fernlife.site/desktop/open?t=TOK"] {
            assert_eq!(decide_plain(url), NavDecision::Cancel, "{url}");
        }
        assert_eq!(decide(&u("https://fernlife.site/desktop/start-google?t=TOK"), &origin(), None, |_| false), NavDecision::Cancel);
    }

    #[test]
    fn a_sentinel_path_on_another_origin_is_cancelled() {
        assert_eq!(decide_plain("https://evil.example/desktop/start-google?t=TOK"), NavDecision::Cancel);
    }

    #[test]
    fn a_sentinel_path_on_the_turnstile_origin_is_cancelled_but_other_turnstile_loads_pass() {
        for path in ["/desktop/start-google", "/desktop/connect-calendar", "/desktop/open"] {
            assert_eq!(decide_plain(&format!("https://challenges.cloudflare.com{path}?t=TOK")), NavDecision::Cancel, "{path}");
        }
        assert_eq!(decide_plain("https://challenges.cloudflare.com/cdn-cgi/challenge-platform/x"), NavDecision::Allow);
    }

    #[test]
    fn the_debug_origin_works_the_same_way() {
        let dev = u("http://localhost:3000");
        assert_eq!(decide(&u("http://localhost:3000/today"), &dev, None, |_| false), NavDecision::Allow);
        assert_eq!(decide(&u("http://localhost:3001/today"), &dev, None, |_| false), NavDecision::Cancel);
        assert_eq!(decide(&u("http://localhost:3000/desktop/start-google?t=T"), &dev, Some("T"), |_| false), NavDecision::Sentinel(SentinelAction::StartGoogle));
    }
}
