use crate::consts::{EXCHANGE_PATH, HEALTH_PATH, SESSION_COOKIE_NAMES};
use reqwest::{Client, StatusCode, redirect::Policy};
use std::time::Duration;
use time::OffsetDateTime;
use url::Url;

const REDEEM_TIMEOUT: Duration = Duration::from_secs(10);
const PROBE_TIMEOUT: Duration = Duration::from_secs(5);

/// One generic error on purpose: the app shows the same message whatever went wrong, and never learns (or logs) why a code was refused.
#[derive(Debug, PartialEq, Eq)]
pub(crate) enum ExchangeError {
    /// The server said no, redirected, or answered without a usable session cookie.
    Rejected,
    /// The server could not be reached in time.
    Network,
}

/// The session cookie Fern's server issued, reduced to what the shell installs. Host and path are fixed by the shell, never copied from the header.
#[derive(Debug, Clone, PartialEq, Eq)]
pub(crate) struct SessionCookie {
    pub(crate) name: String,
    pub(crate) value: String,
    pub(crate) host: String,
    pub(crate) path: String,
    pub(crate) secure: bool,
    pub(crate) http_only: bool,
    pub(crate) same_site: Option<String>,
    pub(crate) expires: Option<OffsetDateTime>,
}

/// Reads one `Set-Cookie` header. Only the two better-auth session cookie names are accepted; a `Domain` attribute, an empty value, an already-expired
/// cookie, or a `__Secure-` name without `Secure` is refused. `host` comes from the configured origin.
pub(crate) fn cookie_from_set_cookie(header: &str, host: &str) -> Result<SessionCookie, ExchangeError> {
    let mut parts = header.split(';').map(str::trim);
    let (name, value) = parts.next().and_then(|first| first.split_once('=')).ok_or(ExchangeError::Rejected)?;
    if !SESSION_COOKIE_NAMES.contains(&name) || value.is_empty() || host.is_empty() {
        return Err(ExchangeError::Rejected);
    }
    let (mut secure, mut http_only, mut same_site, mut expires, mut has_expires_attribute) = (false, false, None, None, false);
    for attribute in parts {
        let (key, val) = attribute.split_once('=').map_or((attribute.trim(), ""), |(k, v)| (k.trim(), v.trim()));
        match key.to_ascii_lowercase().as_str() {
            "domain" => return Err(ExchangeError::Rejected),
            "secure" => secure = true,
            "httponly" => http_only = true,
            "samesite" => same_site = Some(val.to_ascii_lowercase()).filter(|v| matches!(v.as_str(), "lax" | "strict" | "none")),
            "max-age" => {
                let seconds: i64 = val.parse().map_err(|_| ExchangeError::Rejected)?;
                if seconds <= 0 {
                    return Err(ExchangeError::Rejected);
                }
                expires = Some(OffsetDateTime::now_utc().checked_add(time::Duration::seconds(seconds)).ok_or(ExchangeError::Rejected)?);
            }
            "expires" => has_expires_attribute = true,
            _ => {}
        }
    }
    // An HTTP-date `Expires` is not parsed here; without a `Max-Age` it would silently become a session cookie, so refuse it.
    if name.starts_with("__Secure-") && !secure || !http_only || (has_expires_attribute && expires.is_none()) {
        return Err(ExchangeError::Rejected);
    }
    Ok(SessionCookie { name: name.into(), value: value.into(), host: host.into(), path: "/".into(), secure, http_only, same_site, expires })
}

fn client(timeout: Duration) -> reqwest::Result<Client> {
    // No redirects (a redirected code could be sent somewhere else) and no cookie jar (the request carries no session).
    Client::builder().redirect(Policy::none()).timeout(timeout).build()
}

pub(crate) async fn redeem(origin: &Url, code: &str, state: &str, verifier: &str) -> Result<Vec<SessionCookie>, ExchangeError> {
    redeem_within(origin, code, state, verifier, REDEEM_TIMEOUT).await
}

async fn redeem_within(origin: &Url, code: &str, state: &str, verifier: &str, timeout: Duration) -> Result<Vec<SessionCookie>, ExchangeError> {
    let url = origin.join(EXCHANGE_PATH).map_err(|_| ExchangeError::Rejected)?;
    let host = origin.host_str().ok_or(ExchangeError::Rejected)?;
    let body = serde_json::json!({ "code": code, "state": state, "verifier": verifier });
    let response = client(timeout)
        .map_err(|_| ExchangeError::Network)?
        .post(url)
        .header(reqwest::header::CONTENT_TYPE, "application/json")
        .body(body.to_string())
        .send()
        .await
        .map_err(|_| ExchangeError::Network)?;
    if response.status() != StatusCode::OK {
        return Err(ExchangeError::Rejected);
    }
    let mut cookies = Vec::new();
    for header in response.headers().get_all(reqwest::header::SET_COOKIE) {
        let header = header.to_str().map_err(|_| ExchangeError::Rejected)?;
        cookies.push(cookie_from_set_cookie(header, host)?);
    }
    // Exactly one session cookie: several would leave it ambiguous which one is installed.
    match cookies.as_slice() {
        [only] if is_acceptable_for_origin(only, origin) => Ok(cookies),
        _ => Err(ExchangeError::Rejected),
    }
}

/// On an https origin the session cookie must be `Secure`; the plain-http development origin cannot carry one.
fn is_acceptable_for_origin(cookie: &SessionCookie, origin: &Url) -> bool {
    origin.scheme() != "https" || cookie.secure
}

/// True when Fern answers its health route with 200 in time. No cookies, no redirects.
pub(crate) async fn probe(origin: &Url) -> bool {
    probe_within(origin, PROBE_TIMEOUT).await
}

async fn probe_within(origin: &Url, timeout: Duration) -> bool {
    let (Ok(url), Ok(client)) = (origin.join(HEALTH_PATH), client(timeout)) else { return false };
    client.get(url).send().await.is_ok_and(|r| r.status() == StatusCode::OK)
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::io::{Read, Write};
    use std::net::TcpListener;
    use std::sync::mpsc;
    use std::thread;

    fn run<T>(future: impl std::future::Future<Output = T>) -> T {
        tauri::async_runtime::block_on(future)
    }

    /// Answers each connection with the next canned response (or after a delay), and sends every raw request to the channel.
    fn serve(responses: Vec<(&'static str, u64)>) -> (Url, mpsc::Receiver<String>) {
        let listener = TcpListener::bind("127.0.0.1:0").unwrap();
        let url = Url::parse(&format!("http://127.0.0.1:{}", listener.local_addr().unwrap().port())).unwrap();
        let (tx, rx) = mpsc::channel();
        thread::spawn(move || {
            for (response, delay_ms) in responses {
                let Ok((mut stream, _)) = listener.accept() else { return };
                let mut raw = Vec::new();
                let mut buf = [0u8; 4096];
                loop {
                    let n = stream.read(&mut buf).unwrap_or(0);
                    raw.extend_from_slice(&buf[..n]);
                    let text = String::from_utf8_lossy(&raw).to_string();
                    let done = text.split_once("\r\n\r\n").is_some_and(|(head, body)| {
                        let len = head.to_ascii_lowercase().lines().find_map(|l| l.strip_prefix("content-length:").map(|v| v.trim().parse::<usize>().unwrap_or(0))).unwrap_or(0);
                        body.len() >= len
                    });
                    if n == 0 || done {
                        break;
                    }
                }
                let _ = tx.send(String::from_utf8_lossy(&raw).to_string());
                thread::sleep(Duration::from_millis(delay_ms));
                let _ = stream.write_all(response.as_bytes());
            }
        });
        (url, rx)
    }

    const OK_COOKIE: &str = "HTTP/1.1 200 OK\r\nContent-Type: application/json\r\nCache-Control: no-store\r\nSet-Cookie: better-auth.session_token=abc.def; Path=/; Max-Age=3600; HttpOnly; SameSite=Lax\r\nContent-Length: 11\r\nConnection: close\r\n\r\n{\"ok\":true}";

    #[test]
    fn cookie_parsing_accepts_both_names_and_keeps_the_flags() {
        let plain = cookie_from_set_cookie("better-auth.session_token=v.1; Path=/; Max-Age=3600; HttpOnly; SameSite=Lax", "fernlife.site").unwrap();
        assert_eq!((plain.name.as_str(), plain.value.as_str(), plain.host.as_str(), plain.path.as_str()), ("better-auth.session_token", "v.1", "fernlife.site", "/"));
        assert!(plain.http_only && !plain.secure);
        assert_eq!(plain.same_site.as_deref(), Some("lax"));
        let left = plain.expires.unwrap() - OffsetDateTime::now_utc();
        assert!(left > time::Duration::seconds(3590) && left <= time::Duration::seconds(3600));
        let secure = cookie_from_set_cookie("__Secure-better-auth.session_token=v; Path=/; Max-Age=60; Secure; HttpOnly; SameSite=Strict", "fernlife.site").unwrap();
        assert!(secure.secure && secure.http_only);
        assert_eq!(secure.same_site.as_deref(), Some("strict"));
    }

    #[test]
    fn cookie_parsing_refuses_anything_unexpected() {
        for header in [
            "better-auth.session_token=v; Domain=fernlife.site; Path=/",
            "better-auth.session_token=v; domain=evil.example",
            "other_cookie=v; Path=/",
            "better-auth.session_data=v; Path=/",
            "better-auth.session_token=; Path=/",
            "better-auth.session_token; Path=/",
            "__Secure-better-auth.session_token=v; Path=/; HttpOnly",
            "better-auth.session_token=v; HttpOnly; Max-Age=0",
            "better-auth.session_token=v; HttpOnly; Max-Age=-5",
            "better-auth.session_token=v; HttpOnly; Max-Age=soon",
            "",
        ] {
            assert_eq!(cookie_from_set_cookie(header, "fernlife.site"), Err(ExchangeError::Rejected), "{header}");
        }
    }

    #[test]
    fn cookie_parsing_ignores_spacing_around_attributes_and_rejects_unreadable_expiry() {
        for header in [
            "better-auth.session_token=v; Domain =fernlife.site; HttpOnly",
            "better-auth.session_token=v; Domain= fernlife.site; HttpOnly",
            "better-auth.session_token=v; HttpOnly; Max-Age =0",
            "better-auth.session_token=v; HttpOnly; Max-Age= -1",
            // Expires without Max-Age cannot be honored here, so it must not silently become a session cookie.
            "better-auth.session_token=v; HttpOnly; Expires=Wed, 21 Oct 2015 07:28:00 GMT",
            "better-auth.session_token=v; HttpOnly; Max-Age=9223372036854775807",
            "better-auth.session_token=v; HttpOnly; Max-Age=99999999999999999999",
            // HttpOnly is required: a session cookie that page scripts can read is refused.
            "better-auth.session_token=v; Path=/; Max-Age=60",
        ] {
            assert_eq!(cookie_from_set_cookie(header, "fernlife.site"), Err(ExchangeError::Rejected), "{header}");
        }
        let both = cookie_from_set_cookie("better-auth.session_token=v; HttpOnly; Max-Age = 60 ; Expires=Wed, 21 Oct 2015 07:28:00 GMT", "fernlife.site").unwrap();
        assert!(both.expires.unwrap() > OffsetDateTime::now_utc(), "Max-Age wins over Expires");
    }

    fn respond_with(set_cookies: &[&str]) -> &'static str {
        let lines: String = set_cookies.iter().map(|c| format!("Set-Cookie: {c}\r\n")).collect();
        Box::leak(format!("HTTP/1.1 200 OK\r\n{lines}Content-Length: 11\r\nConnection: close\r\n\r\n{{\"ok\":true}}").into_boxed_str())
    }

    #[test]
    fn several_session_cookies_are_refused_rather_than_guessed_between() {
        let two = respond_with(&["better-auth.session_token=a; HttpOnly; Max-Age=60", "better-auth.session_token=b; HttpOnly; Max-Age=60"]);
        let (origin, _) = serve(vec![(two, 0)]);
        assert_eq!(run(redeem(&origin, "c", "s", "v")), Err(ExchangeError::Rejected));
        let mixed = respond_with(&["better-auth.session_token=a; HttpOnly; Max-Age=60", "__Secure-better-auth.session_token=b; Secure; HttpOnly; Max-Age=60"]);
        let (origin, _) = serve(vec![(mixed, 0)]);
        assert_eq!(run(redeem(&origin, "c", "s", "v")), Err(ExchangeError::Rejected));
    }

    #[test]
    fn a_secure_cookie_is_required_on_https_only() {
        // Plain-http development origin: Secure is not required (a Secure cookie would not even be sent back over http).
        let (dev, _) = serve(vec![(respond_with(&["better-auth.session_token=a; HttpOnly; Max-Age=60"]), 0)]);
        assert_eq!(run(redeem(&dev, "c", "s", "v")).map(|c| c.len()), Ok(1));
        assert!(!is_acceptable_for_origin(&cookie_from_set_cookie("better-auth.session_token=a; HttpOnly; Max-Age=60", "fernlife.site").unwrap(), &Url::parse("https://fernlife.site").unwrap()));
        assert!(is_acceptable_for_origin(&cookie_from_set_cookie("__Secure-better-auth.session_token=a; Secure; HttpOnly; Max-Age=60", "fernlife.site").unwrap(), &Url::parse("https://fernlife.site").unwrap()));
        assert!(is_acceptable_for_origin(&cookie_from_set_cookie("better-auth.session_token=a; HttpOnly; Max-Age=60", "localhost").unwrap(), &Url::parse("http://localhost:3000").unwrap()));
    }

    #[test]
    fn a_good_answer_returns_the_cookie_and_sends_only_the_json_body() {
        let (origin, requests) = serve(vec![(OK_COOKIE, 0)]);
        let cookies = run(redeem(&origin, "the-code", "the-state", "the-verifier")).unwrap();
        assert_eq!(cookies.len(), 1);
        assert_eq!(cookies[0].host, "127.0.0.1");
        let raw = requests.recv_timeout(Duration::from_secs(2)).unwrap();
        let lower = raw.to_ascii_lowercase();
        assert!(raw.starts_with("POST /api/auth/desktop/exchange "), "{raw}");
        assert!(lower.contains("content-type: application/json"));
        assert!(!lower.contains("\r\ncookie:") && !lower.contains("\r\norigin:"));
        let body: serde_json::Value = serde_json::from_str(raw.split_once("\r\n\r\n").unwrap().1).unwrap();
        assert_eq!(body, serde_json::json!({ "code": "the-code", "state": "the-state", "verifier": "the-verifier" }));
    }

    #[test]
    fn an_ok_answer_without_a_valid_cookie_is_an_error() {
        let none = "HTTP/1.1 200 OK\r\nContent-Length: 11\r\nConnection: close\r\n\r\n{\"ok\":true}";
        let wrong = "HTTP/1.1 200 OK\r\nSet-Cookie: tracking=1; Path=/\r\nContent-Length: 11\r\nConnection: close\r\n\r\n{\"ok\":true}";
        let domain = "HTTP/1.1 200 OK\r\nSet-Cookie: better-auth.session_token=v; HttpOnly; Domain=fernlife.site\r\nContent-Length: 11\r\nConnection: close\r\n\r\n{\"ok\":true}";
        for response in [none, wrong, domain] {
            let (origin, _) = serve(vec![(response, 0)]);
            assert_eq!(run(redeem(&origin, "c", "s", "v")), Err(ExchangeError::Rejected), "{response}");
        }
    }

    #[test]
    fn a_400_is_the_generic_error() {
        let (origin, _) = serve(vec![("HTTP/1.1 400 Bad Request\r\nContent-Length: 19\r\nConnection: close\r\n\r\n{\"error\":\"invalid\"}", 0)]);
        assert_eq!(run(redeem(&origin, "c", "s", "v")), Err(ExchangeError::Rejected));
    }

    #[test]
    fn a_redirect_is_refused_and_not_followed() {
        let (origin, requests) = serve(vec![("HTTP/1.1 302 Found\r\nLocation: http://127.0.0.1:9/elsewhere\r\nSet-Cookie: better-auth.session_token=v; Path=/\r\nContent-Length: 0\r\nConnection: close\r\n\r\n", 0)]);
        assert_eq!(run(redeem(&origin, "c", "s", "v")), Err(ExchangeError::Rejected));
        requests.recv_timeout(Duration::from_secs(2)).unwrap();
        assert!(requests.recv_timeout(Duration::from_millis(300)).is_err());
    }

    #[test]
    fn a_slow_server_times_out() {
        let (origin, _) = serve(vec![(OK_COOKIE, 1500)]);
        assert_eq!(run(redeem_within(&origin, "c", "s", "v", Duration::from_millis(300))), Err(ExchangeError::Network));
    }

    #[test]
    fn nothing_listening_is_a_network_error() {
        let closed = TcpListener::bind("127.0.0.1:0").unwrap();
        let origin = Url::parse(&format!("http://127.0.0.1:{}", closed.local_addr().unwrap().port())).unwrap();
        drop(closed);
        assert_eq!(run(redeem(&origin, "c", "s", "v")), Err(ExchangeError::Network));
    }

    #[test]
    fn probe_is_true_for_200_only() {
        let (up, requests) = serve(vec![("HTTP/1.1 200 OK\r\nContent-Length: 11\r\nConnection: close\r\n\r\n{\"ok\":true}", 0)]);
        assert!(run(probe(&up)));
        let raw = requests.recv_timeout(Duration::from_secs(2)).unwrap();
        assert!(raw.starts_with("GET /api/health "), "{raw}");
        assert!(!raw.to_ascii_lowercase().contains("\r\ncookie:"));
        let (broken, _) = serve(vec![("HTTP/1.1 500 Internal Server Error\r\nContent-Length: 0\r\nConnection: close\r\n\r\n", 0)]);
        assert!(!run(probe(&broken)));
        let (redirect, _) = serve(vec![("HTTP/1.1 302 Found\r\nLocation: /elsewhere\r\nContent-Length: 0\r\nConnection: close\r\n\r\n", 0)]);
        assert!(!run(probe(&redirect)));
        let closed = TcpListener::bind("127.0.0.1:0").unwrap();
        let down = Url::parse(&format!("http://127.0.0.1:{}", closed.local_addr().unwrap().port())).unwrap();
        drop(closed);
        assert!(!run(probe(&down)));
        let (slow, _) = serve(vec![("HTTP/1.1 200 OK\r\nContent-Length: 0\r\nConnection: close\r\n\r\n", 1500)]);
        assert!(!run(probe_within(&slow, Duration::from_millis(300))));
    }
}
