use crate::consts::{CONNECT_CALENDAR_PATH, OPEN_PATH, START_GOOGLE_PATH, TOKEN_QUERY_KEY};
use url::Url;

#[derive(Debug, PartialEq, Eq)]
pub(crate) enum SentinelAction {
    StartGoogle,
    ConnectCalendar { intent: String },
    Open { url: Url },
}

/// Same scheme and same origin. The scheme check matters: `blob:` and `filesystem:` URLs report their inner origin, so origin alone would let `blob:https://fernlife.site/x` through.
pub(crate) fn same_origin(url: &Url, origin: &Url) -> bool {
    url.scheme() == origin.scheme() && url.origin() == origin.origin()
}

/// True for the three exact paths the web code uses to talk to the shell.
pub(crate) fn is_sentinel_path(path: &str) -> bool {
    matches!(path, START_GOOGLE_PATH | CONNECT_CALENDAR_PATH | OPEN_PATH)
}

/// Validates a URL the web page asked the shell to open in the default browser: absolute `http` or `https` with a host, nothing else.
pub(crate) fn open_target(url: &Url) -> Option<Url> {
    let web = matches!(url.scheme(), "http" | "https") && url.host_str().is_some_and(|h| !h.is_empty());
    web.then(|| url.clone())
}

/// Compares in time that depends only on the length, not on where the first difference is.
fn token_matches(given: &str, current: Option<&str>) -> bool {
    let Some(current) = current else { return false };
    if given.is_empty() || given.len() != current.len() {
        return false;
    }
    given.bytes().zip(current.bytes()).fold(0u8, |diff, (a, b)| diff | (a ^ b)) == 0
}

/// The value of `key` if it appears exactly once.
fn single<'a>(pairs: &'a [(String, String)], key: &str) -> Option<&'a str> {
    let mut found = pairs.iter().filter(|(k, _)| k == key);
    let first = found.next()?;
    found.next().is_none().then_some(first.1.as_str())
}

/// An opaque id from the server: URL-safe base64 characters only, 16 to 128 long.
fn is_intent(value: &str) -> bool {
    (16..=128).contains(&value.len()) && value.bytes().all(|b| b.is_ascii_alphanumeric() || b == b'-' || b == b'_')
}

/// Reads a same-origin sentinel URL. `None` unless the path is a sentinel, the `t` matches the current token, and the parameters are exactly the expected ones.
pub(crate) fn parse(url: &Url, origin: &Url, current_token: Option<&str>) -> Option<SentinelAction> {
    if !same_origin(url, origin) || !is_sentinel_path(url.path()) {
        return None;
    }
    let pairs: Vec<(String, String)> = url.query_pairs().map(|(k, v)| (k.into_owned(), v.into_owned())).collect();
    if !token_matches(single(&pairs, TOKEN_QUERY_KEY)?, current_token) {
        return None;
    }
    let only = |keys: &[&str]| pairs.len() == keys.len() && keys.iter().all(|k| single(&pairs, k).is_some());
    match url.path() {
        START_GOOGLE_PATH if only(&[TOKEN_QUERY_KEY]) => Some(SentinelAction::StartGoogle),
        CONNECT_CALENDAR_PATH if only(&["intent", TOKEN_QUERY_KEY]) => {
            let intent = single(&pairs, "intent")?;
            is_intent(intent).then(|| SentinelAction::ConnectCalendar { intent: intent.to_string() })
        }
        OPEN_PATH if only(&["url", TOKEN_QUERY_KEY]) => {
            let nested = Url::parse(single(&pairs, "url")?).ok()?;
            open_target(&nested).map(|url| SentinelAction::Open { url })
        }
        _ => None,
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::Value;

    fn origin() -> Url {
        Url::parse("https://fernlife.site").unwrap()
    }
    fn u(s: &str) -> Url {
        Url::parse(s).unwrap()
    }
    const INTENT: &str = "Zk3nQ9vXw2LmT8aRb5YcUe1HdGfJ7pSoNiK4yVxA0qE";

    #[test]
    fn start_google_with_the_right_token() {
        let got = parse(&u("https://fernlife.site/desktop/start-google?t=TOK"), &origin(), Some("TOK"));
        assert_eq!(got, Some(SentinelAction::StartGoogle));
    }

    #[test]
    fn a_missing_wrong_or_empty_token_gives_nothing() {
        for q in ["", "?t=", "?t=WRONG", "?t=TOKX", "?t=TO", "?x=TOK", "?t=TOK&t=TOK"] {
            let url = u(&format!("https://fernlife.site/desktop/start-google{q}"));
            assert_eq!(parse(&url, &origin(), Some("TOK")), None, "{q}");
        }
        assert_eq!(parse(&u("https://fernlife.site/desktop/start-google?t=TOK"), &origin(), None), None);
        assert_eq!(parse(&u("https://fernlife.site/desktop/start-google?t="), &origin(), Some("")), None);
    }

    #[test]
    fn a_sentinel_path_on_another_origin_gives_nothing() {
        for host in ["https://evil.example", "http://fernlife.site", "https://fernlife.site:8443", "https://sub.fernlife.site"] {
            let url = u(&format!("{host}/desktop/start-google?t=TOK"));
            assert_eq!(parse(&url, &origin(), Some("TOK")), None, "{host}");
        }
    }

    #[test]
    fn other_paths_are_not_sentinels() {
        for p in ["/desktop/confirm", "/desktop/start-google/", "/desktop/start-googlex", "/today", "/desktop"] {
            assert_eq!(parse(&u(&format!("https://fernlife.site{p}?t=TOK")), &origin(), Some("TOK")), None, "{p}");
        }
    }

    #[test]
    fn connect_calendar_needs_one_good_intent() {
        let ok = format!("https://fernlife.site/desktop/connect-calendar?intent={INTENT}&t=TOK");
        assert_eq!(parse(&u(&ok), &origin(), Some("TOK")), Some(SentinelAction::ConnectCalendar { intent: INTENT.into() }));
        for q in ["?t=TOK", "?intent=&t=TOK", "?intent=has%20space&t=TOK", "?intent=short&t=TOK", &format!("?intent={INTENT}&intent={INTENT}&t=TOK"), &format!("?intent={INTENT}x%2F&t=TOK")] {
            let url = u(&format!("https://fernlife.site/desktop/connect-calendar{q}"));
            assert_eq!(parse(&url, &origin(), Some("TOK")), None, "{q}");
        }
    }

    #[test]
    fn open_accepts_only_absolute_http_and_https() {
        let enc = |s: &str| url::form_urlencoded::byte_serialize(s.as_bytes()).collect::<String>();
        let make = |nested: &str| u(&format!("https://fernlife.site/desktop/open?url={}&t=TOK", enc(nested)));
        assert_eq!(parse(&make("https://example.com/a?b=1"), &origin(), Some("TOK")), Some(SentinelAction::Open { url: u("https://example.com/a?b=1") }));
        assert_eq!(parse(&make("http://example.com"), &origin(), Some("TOK")), Some(SentinelAction::Open { url: u("http://example.com") }));
        for bad in ["/terms", "terms", "", "not a url", "javascript:alert(1)", "file:///etc/passwd", "ftp://x.example/a", "data:text/html,hi", "fern://auth?code=a&state=b", "https://", "mailto:a@b.c"] {
            assert_eq!(parse(&make(bad), &origin(), Some("TOK")), None, "{bad}");
        }
        let no_url = u("https://fernlife.site/desktop/open?t=TOK");
        assert_eq!(parse(&no_url, &origin(), Some("TOK")), None);
        let two = u("https://fernlife.site/desktop/open?url=https%3A%2F%2Fa.example&url=https%3A%2F%2Fb.example&t=TOK");
        assert_eq!(parse(&two, &origin(), Some("TOK")), None);
    }

    #[test]
    fn open_target_rejects_everything_but_http_and_https() {
        assert!(open_target(&u("https://example.com")).is_some());
        assert!(open_target(&u("http://example.com/x")).is_some());
        for bad in ["file:///etc/passwd", "javascript:alert(1)", "data:text/plain,x", "ftp://x.example", "fern://auth"] {
            assert!(open_target(&u(bad)).is_none(), "{bad}");
        }
    }

    #[test]
    fn every_url_in_the_shared_fixture_parses_to_its_action() {
        let raw = include_str!("../tests/fixtures/sentinel-urls.json");
        let fixture: Value = serde_json::from_str(raw).unwrap();
        let origin = u(fixture["origin"].as_str().unwrap());
        let token = fixture["token"].as_str().unwrap();
        let urls = fixture["urls"].as_array().unwrap();
        assert!(urls.len() >= 4);
        for entry in urls {
            let url = u(entry["url"].as_str().unwrap());
            let want = match entry["action"].as_str().unwrap() {
                "StartGoogle" => SentinelAction::StartGoogle,
                "ConnectCalendar" => SentinelAction::ConnectCalendar { intent: entry["intent"].as_str().unwrap().into() },
                "Open" => SentinelAction::Open { url: u(entry["open_url"].as_str().unwrap()) },
                other => panic!("unknown action {other}"),
            };
            assert_eq!(parse(&url, &origin, Some(token)), Some(want), "{url}");
        }
    }
}
