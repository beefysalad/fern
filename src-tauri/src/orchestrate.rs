use crate::{
    consts::{FAILURE_MARKER, JS_GLOBAL, READY_EVENT, SESSION_COOKIE_NAMES},
    deeplink::{self, DeepLink},
    exchange::{self, ExchangeError, SessionCookie},
    flow::{Flow, FlowManager},
    launch::{self, MAIN_LABEL},
    nav_policy::{self, NavDecision},
    sentinel::{self, SentinelAction},
};
use base64::{Engine, engine::general_purpose::URL_SAFE_NO_PAD};
use cookie::{Cookie, SameSite};
use std::sync::{Arc, Mutex};
use tauri::{AppHandle, Manager, Runtime, WebviewWindow};
use url::Url;

#[derive(Debug, PartialEq, Eq)]
pub(crate) enum FlowOutcome {
    Installed,
    Failed,
    Discarded,
}

#[derive(Debug, Clone, Copy)]
pub(crate) struct CookieReadError;

pub(crate) trait FlowDeps {
    async fn session_cookie(&self) -> Result<Option<String>, CookieReadError>;
    async fn redeem(&self, code: &str, flow: &Flow) -> Result<Vec<SessionCookie>, ExchangeError>;
    fn is_current(&self, generation: u64) -> bool;
    async fn install(&self, c: &[SessionCookie]) -> Result<(), ExchangeError>;
    fn finish(&self, generation: u64);
}

fn failed_if_current(deps: &impl FlowDeps, generation: u64) -> FlowOutcome {
    if !deps.is_current(generation) {
        return FlowOutcome::Discarded;
    }
    deps.finish(generation);
    FlowOutcome::Failed
}

async fn check_snapshot(flow: &Flow, deps: &impl FlowDeps) -> Result<(), FlowOutcome> {
    if !deps.is_current(flow.generation) {
        return Err(FlowOutcome::Discarded);
    }
    let cookie = deps.session_cookie().await;
    if !deps.is_current(flow.generation) {
        return Err(FlowOutcome::Discarded);
    }
    match cookie {
        Ok(cookie) if cookie == flow.cookie_snapshot => Ok(()),
        Ok(_) => {
            deps.finish(flow.generation);
            Err(FlowOutcome::Discarded)
        }
        Err(_) => Err(failed_if_current(deps, flow.generation)),
    }
}

pub(crate) async fn complete_flow(
    flow: &Flow,
    link: &DeepLink,
    deps: &impl FlowDeps,
) -> FlowOutcome {
    if let Err(outcome) = check_snapshot(flow, deps).await {
        return outcome;
    }
    let redeemed = deps.redeem(&link.code, flow).await;
    // Even a rejected exchange must leave an account changed during the request alone.
    if let Err(outcome) = check_snapshot(flow, deps).await {
        return outcome;
    }
    let Ok(cookies) = redeemed else {
        return failed_if_current(deps, flow.generation);
    };
    let [cookie] = cookies.as_slice() else {
        return failed_if_current(deps, flow.generation);
    };
    if deps.install(&cookies).await.is_err() {
        return failed_if_current(deps, flow.generation);
    }
    if !deps.is_current(flow.generation) {
        return FlowOutcome::Discarded;
    }
    let installed = deps.session_cookie().await;
    if !deps.is_current(flow.generation) {
        return FlowOutcome::Discarded;
    }
    if !matches!(installed, Ok(Some(value)) if value == cookie.value) {
        return failed_if_current(deps, flow.generation);
    }
    deps.finish(flow.generation);
    FlowOutcome::Installed
}

pub(crate) fn auth_url(origin: &Url, next: &str) -> Url {
    let mut url = origin.join("/auth").expect("valid auth URL");
    url.query_pairs_mut().append_pair("next", next);
    url
}

pub(crate) fn failed_url(origin: &Url) -> Url {
    origin.join(FAILURE_MARKER).expect("valid failure URL")
}

pub(crate) fn navigation_for(outcome: &FlowOutcome, origin: &Url) -> Option<Url> {
    match outcome {
        FlowOutcome::Installed => Some(origin.join("/today").expect("valid today URL")),
        FlowOutcome::Failed => Some(failed_url(origin)),
        FlowOutcome::Discarded => None,
    }
}

#[derive(Default)]
pub(crate) struct TokenStore {
    current: Option<String>,
    #[cfg(debug_assertions)]
    previous: Option<String>,
}

impl TokenStore {
    pub(crate) fn rotate(&mut self) -> String {
        self.invalidate();
        let token = random_token();
        self.current = Some(token.clone());
        token
    }
    pub(crate) fn invalidate(&mut self) {
        #[cfg(debug_assertions)]
        if let Some(old) = self.current.take() {
            self.previous = Some(old);
        }
        self.current = None;
    }
    pub(crate) fn matches(&self, token: &str) -> bool {
        self.current.as_deref() == Some(token)
    }
}

fn random_token() -> String {
    let mut bytes = [0u8; 32];
    getrandom::fill(&mut bytes).expect("operating system randomness unavailable");
    URL_SAFE_NO_PAD.encode(bytes)
}

enum DocumentEvent {
    Replacement,
    CancelledSentinel,
}
fn apply_document_event(tokens: &mut TokenStore, event: DocumentEvent) {
    if matches!(event, DocumentEvent::Replacement) {
        tokens.invalidate();
    }
}

#[derive(Default)]
struct DocumentState {
    tokens: TokenStore,
    loading: bool,
    // Changes on replacement or a new sign-in attempt; prevents a late task from navigating a newer document.
    epoch: u64,
}

impl DocumentState {
    fn invalidate(&mut self) {
        apply_document_event(&mut self.tokens, DocumentEvent::Replacement);
        self.loading = false;
        self.epoch += 1;
    }

    fn finish_load(&mut self, trusted: bool) -> Option<String> {
        // WebView2 can report NavigationCompleted even for cancelled navigations. Only
        // a committed load (ContentLoading / WKWebView didCommitNavigation) can rotate.
        if !std::mem::take(&mut self.loading) || !trusted {
            return None;
        }
        Some(self.tokens.rotate())
    }
}

#[derive(Default)]
pub(crate) struct ShellState {
    document: Mutex<DocumentState>,
    flows: FlowManager,
    #[cfg(debug_assertions)]
    browser_opens: std::sync::atomic::AtomicU64,
    #[cfg(debug_assertions)]
    flows_started: std::sync::atomic::AtomicU64,
}

impl ShellState {
    fn document(&self) -> std::sync::MutexGuard<'_, DocumentState> {
        self.document.lock().expect("document state mutex poisoned")
    }

    pub(crate) fn replace_document(&self) {
        let mut doc = self.document();
        doc.invalidate();
        self.flows.cancel();
    }

    pub(crate) fn document_started(&self) {
        let mut doc = self.document();
        doc.invalidate();
        doc.loading = true;
        self.flows.cancel();
    }

    fn flow_current(&self, epoch: u64, generation: u64) -> bool {
        let doc = self.document();
        doc.epoch == epoch && doc.tokens.current.is_some() && self.flows.is_current(generation)
    }

    fn current_document(&self, epoch: u64) -> bool {
        let doc = self.document();
        doc.epoch == epoch && doc.tokens.current.is_some()
    }

    pub(crate) fn make_ready<R: Runtime>(
        &self,
        window: &WebviewWindow<R>,
        origin: &Url,
        loaded: &Url,
    ) {
        let trusted =
            sentinel::same_origin(loaded, origin) && window.url().ok().as_ref() == Some(loaded);
        let Some(token) = self.document().finish_load(trusted) else {
            return;
        };
        let script = format!(
            "(()=>{{{}const d=window[{}];if(!d)return;d.token={};d.ready=true;window.dispatchEvent(new Event({}));}})()",
            guard_script(origin),
            js(JS_GLOBAL),
            js(&token),
            js(READY_EVENT)
        );
        if window.eval(script).is_err() {
            let mut doc = self.document();
            if doc.tokens.matches(&token) {
                doc.tokens.invalidate();
            }
        }
    }

    pub(crate) fn navigation<R: Runtime>(
        self: &Arc<Self>,
        app: &AppHandle<R>,
        origin: &Url,
        url: &Url,
    ) -> bool {
        let mut doc = self.document();
        let decision = nav_policy::decide(url, origin, doc.tokens.current.as_deref(), |_| false);
        match decision {
            NavDecision::Allow => true,
            NavDecision::Cancel => false,
            NavDecision::Sentinel(action) => {
                apply_document_event(&mut doc.tokens, DocumentEvent::CancelledSentinel);
                if matches!(action, SentinelAction::StartGoogle) {
                    doc.epoch += 1;
                    self.flows.cancel();
                }
                let epoch = doc.epoch;
                drop(doc);
                let state = Arc::clone(self);
                let app = app.clone();
                let origin = origin.clone();
                tauri::async_runtime::spawn(async move {
                    state.handle_sentinel(&app, origin, action, epoch).await;
                });
                false
            }
        }
    }

    async fn handle_sentinel<R: Runtime>(
        self: Arc<Self>,
        app: &AppHandle<R>,
        origin: Url,
        action: SentinelAction,
        epoch: u64,
    ) {
        let Some(window) = app.get_webview_window(MAIN_LABEL) else {
            return;
        };
        if !self.current_document(epoch) {
            return;
        }
        match action {
            SentinelAction::StartGoogle => {
                let snapshot = read_cookie(&window, &origin).await;
                let flow = {
                    let doc = self.document();
                    if doc.epoch != epoch || doc.tokens.current.is_none() {
                        return;
                    }
                    let Ok(snapshot) = snapshot else {
                        drop(doc);
                        self.navigate_if_current(window, epoch, failed_url(&origin));
                        return;
                    };
                    self.flows.start(snapshot)
                };
                #[cfg(debug_assertions)]
                self.flows_started
                    .fetch_add(1, std::sync::atomic::Ordering::Relaxed);
                let mut next = origin.join("/desktop/confirm").expect("valid confirm URL");
                next.query_pairs_mut()
                    .append_pair("c", &flow.challenge)
                    .append_pair("s", &flow.state);
                let url = auth_url(&origin, &relative_url(&next));
                if self.flow_current(epoch, flow.generation) && !self.open_browser(&url) {
                    self.flows.finish(flow.generation);
                    self.navigate_if_current(window, epoch, failed_url(&origin));
                }
            }
            SentinelAction::ConnectCalendar { intent } => {
                let mut next = origin
                    .join("/desktop/calendar")
                    .expect("valid calendar URL");
                next.query_pairs_mut().append_pair("intent", &intent);
                if self.current_document(epoch) {
                    self.open_browser(&auth_url(&origin, &relative_url(&next)));
                }
            }
            SentinelAction::Open { url } => {
                if self.current_document(epoch) {
                    self.open_browser(&url);
                }
            }
        }
    }

    fn open_browser(&self, url: &Url) -> bool {
        if open::that_detached(url.as_str()).is_err() {
            return false;
        }
        #[cfg(debug_assertions)]
        self.browser_opens
            .fetch_add(1, std::sync::atomic::Ordering::Relaxed);
        true
    }

    fn navigate_if_current(
        self: &Arc<Self>,
        window: WebviewWindow<impl Runtime>,
        epoch: u64,
        target: Url,
    ) {
        let state = Arc::clone(self);
        let handle = window.clone();
        let _ = window.run_on_main_thread(move || {
            if state.current_document(epoch) {
                let _ = handle.navigate(target);
            }
        });
    }

    pub(crate) fn handle_link<R: Runtime>(
        self: &Arc<Self>,
        app: &AppHandle<R>,
        url: &Url,
        restore: bool,
    ) {
        if is_calendar_return(url) {
            if restore {
                restore_window(app);
            }
            return;
        }
        let Some(link) = deeplink::parse_deeplink(url.as_str()) else {
            return;
        };
        let Some(window) = app.get_webview_window(MAIN_LABEL) else {
            if restore {
                restore_window(app);
            }
            return;
        };
        let (flow, epoch) = {
            let doc = self.document();
            if doc.tokens.current.is_none() {
                return;
            }
            let Some(flow) = self.flows.claim(&link.state) else {
                return;
            };
            (flow, doc.epoch)
        };
        if restore {
            let _ = window.show();
            let _ = window.unminimize();
            let _ = window.set_focus();
        }
        let state = Arc::clone(self);
        let origin = crate::origin::configured();
        let deps = WebviewDeps {
            state: Arc::clone(self),
            window: window.clone(),
            origin: origin.clone(),
            flow: flow.clone(),
            epoch,
        };
        tauri::async_runtime::spawn(async move {
            let outcome = complete_flow(&flow, &link, &deps).await;
            if let Some(target) = navigation_for(&outcome, &origin) {
                state.navigate_if_current(window, epoch, target);
            }
        });
    }

    #[cfg(debug_assertions)]
    pub(crate) fn frame_test<R: Runtime>(
        self: &Arc<Self>,
        window: &WebviewWindow<R>,
        origin: &Url,
    ) {
        use crate::consts::{
            CONNECT_CALENDAR_PATH, OPEN_PATH, START_GOOGLE_PATH, TOKEN_QUERY_KEY, TURNSTILE_ORIGIN,
        };
        use std::sync::atomic::Ordering;
        if !window
            .url()
            .is_ok_and(|url| sentinel::same_origin(&url, origin))
        {
            return;
        }
        let stale = {
            let doc = self.document();
            if doc.tokens.current.is_none() {
                return;
            }
            doc.tokens.previous.clone().unwrap_or_else(random_token)
        };
        let mut frames = Vec::new();
        for token in [None, Some(stale.as_str())] {
            for path in [START_GOOGLE_PATH, CONNECT_CALENDAR_PATH, OPEN_PATH] {
                let mut url = origin.join(path).expect("valid sentinel URL");
                if let Some(token) = token {
                    url.query_pairs_mut().append_pair(TOKEN_QUERY_KEY, token);
                }
                if path == CONNECT_CALENDAR_PATH {
                    url.query_pairs_mut()
                        .append_pair("intent", "fake-calendar-intent");
                }
                if path == OPEN_PATH {
                    url.query_pairs_mut()
                        .append_pair("url", "https://example.com/");
                }
                frames.push(url.to_string());
            }
        }
        frames.push("https://example.com/".to_owned());
        frames.push(TURNSTILE_ORIGIN.to_owned());
        let script = format!(
            "(()=>{{{}if(!window[{}]?.ready)return;for(const url of {}){{const f=document.createElement('iframe');f.src=url;document.body.appendChild(f);}}}})()",
            guard_script(origin),
            js(JS_GLOBAL),
            serde_json::to_string(&frames).expect("URLs serialize")
        );
        let opens = self.browser_opens.load(Ordering::Relaxed);
        let flows = self.flows_started.load(Ordering::Relaxed);
        if window.eval(script).is_err() {
            return;
        }
        let state = Arc::clone(self);
        tauri::async_runtime::spawn_blocking(move || {
            std::thread::sleep(std::time::Duration::from_secs(2));
            eprintln!(
                "Frame test: browser opens={}, flows started={}",
                state.browser_opens.load(Ordering::Relaxed) - opens,
                state.flows_started.load(Ordering::Relaxed) - flows
            );
        });
    }
}

pub(crate) fn restore_window<R: Runtime>(app: &AppHandle<R>) {
    if let Some(window) = app
        .get_webview_window(MAIN_LABEL)
        .or_else(|| app.get_webview_window(launch::OFFLINE_LABEL))
    {
        let _ = window.show();
        let _ = window.unminimize();
        let _ = window.set_focus();
    } else {
        launch::start(app);
    }
}

fn relative_url(url: &Url) -> String {
    format!("{}?{}", url.path(), url.query().unwrap_or_default())
}
fn js(value: &str) -> String {
    serde_json::to_string(value).expect("string serializes")
}
fn guard_script(origin: &Url) -> String {
    format!(
        "if(window.self!==window.top||location.origin!=={})return;",
        js(&origin.origin().ascii_serialization())
    )
}
pub(crate) fn initialization_script(origin: &Url, version: &str) -> String {
    format!(
        "(()=>{{{}window[{}]={{version:{},ready:false}};}})()",
        guard_script(origin),
        js(JS_GLOBAL),
        js(version)
    )
}

fn session_value<R: Runtime>(
    window: &WebviewWindow<R>,
    host: &str,
) -> Result<Option<String>, CookieReadError> {
    let cookies = window.cookies().map_err(|_| CookieReadError)?;
    session_value_from_cookies(&cookies, host)
}

fn session_value_from_cookies(
    cookies: &[Cookie<'_>],
    host: &str,
) -> Result<Option<String>, CookieReadError> {
    let mut matching = cookies.iter().filter(|c| {
        SESSION_COOKIE_NAMES.contains(&c.name())
            && c.domain() == Some(host)
            && c.path() == Some("/")
    });
    let value = matching.next().map(|c| c.value().to_owned());
    if matching.next().is_some() {
        return Err(CookieReadError);
    }
    Ok(value)
}

async fn read_cookie<R: Runtime>(
    window: &WebviewWindow<R>,
    origin: &Url,
) -> Result<Option<String>, CookieReadError> {
    let host = origin.host_str().ok_or(CookieReadError)?.to_owned();
    let window = window.clone();
    tauri::async_runtime::spawn_blocking(move || session_value(&window, &host))
        .await
        .map_err(|_| CookieReadError)?
}

/// The link the web app's "Return to Fern" anchor opens. It carries no data and never touches a flow.
pub(crate) fn is_calendar_return(url: &Url) -> bool {
    url.as_str() == "fern://calendar"
}

/// Runs `write` on the UI thread, and re-checks `current` there immediately before it.
/// A worker-side check can go stale while the job waits in the queue, so only this one counts.
fn write_if_current(
    dispatch: impl FnOnce(Box<dyn FnOnce() + Send>) -> Result<(), ExchangeError>,
    current: impl FnOnce() -> bool + Send + 'static,
    write: impl FnOnce() -> Result<(), ExchangeError> + Send + 'static,
) -> Result<(), ExchangeError> {
    let (done, result) = std::sync::mpsc::channel();
    dispatch(Box::new(move || {
        let outcome = if current() {
            write()
        } else {
            Err(ExchangeError::Rejected)
        };
        let _ = done.send(outcome);
    }))?;
    result.recv().map_err(|_| ExchangeError::Rejected)?
}

struct WebviewDeps<R: Runtime> {
    state: Arc<ShellState>,
    window: WebviewWindow<R>,
    origin: Url,
    flow: Flow,
    epoch: u64,
}

impl<R: Runtime> FlowDeps for WebviewDeps<R> {
    async fn session_cookie(&self) -> Result<Option<String>, CookieReadError> {
        read_cookie(&self.window, &self.origin).await
    }
    async fn redeem(&self, code: &str, flow: &Flow) -> Result<Vec<SessionCookie>, ExchangeError> {
        let result = exchange::redeem(&self.origin, code, &flow.state, &flow.verifier).await;
        #[cfg(debug_assertions)]
        if let Some(ms) = std::env::var("FERN_DEBUG_EXCHANGE_DELAY_MS")
            .ok()
            .and_then(|raw| raw.parse::<u64>().ok())
        {
            let _ = tauri::async_runtime::spawn_blocking(move || {
                std::thread::sleep(std::time::Duration::from_millis(ms))
            })
            .await;
        }
        result
    }
    fn is_current(&self, generation: u64) -> bool {
        self.state.flow_current(self.epoch, generation)
    }
    async fn install(&self, cookies: &[SessionCookie]) -> Result<(), ExchangeError> {
        let [cookie] = cookies else {
            return Err(ExchangeError::Rejected);
        };
        let cookie = cookie.clone();
        let window = self.window.clone();
        let state = Arc::clone(&self.state);
        let flow = self.flow.clone();
        let epoch = self.epoch;
        tauri::async_runtime::spawn_blocking(move || {
            if !state.flow_current(epoch, flow.generation) {
                return Err(ExchangeError::Rejected);
            }
            let snapshot =
                session_value(&window, &cookie.host).map_err(|_| ExchangeError::Rejected)?;
            if snapshot != flow.cookie_snapshot {
                state.flows.finish(flow.generation);
                return Err(ExchangeError::Rejected);
            }
            let mut native = Cookie::build((cookie.name.clone(), cookie.value.clone()))
                .domain(cookie.host.clone())
                .path(cookie.path.clone())
                .secure(cookie.secure)
                .http_only(cookie.http_only);
            if let Some(site) = cookie.same_site.as_deref() {
                native = native.same_site(match site {
                    "lax" => SameSite::Lax,
                    "strict" => SameSite::Strict,
                    "none" => SameSite::None,
                    _ => return Err(ExchangeError::Rejected),
                });
            }
            if let Some(expires) = cookie.expires {
                native = native.expires(expires);
            }
            let native = native.build();
            let writer = window.clone();
            let guard = Arc::clone(&state);
            let generation = flow.generation;
            write_if_current(
                |job| {
                    window
                        .run_on_main_thread(job)
                        .map_err(|_| ExchangeError::Rejected)
                },
                move || guard.flow_current(epoch, generation),
                move || writer.set_cookie(native).map_err(|_| ExchangeError::Rejected),
            )?;
            let found = window
                .cookies()
                .map_err(|_| ExchangeError::Rejected)?
                .iter()
                .any(|c| {
                    c.name() == cookie.name
                        && c.domain() == Some(&cookie.host)
                        && c.path() == Some(&cookie.path)
                        && c.value() == cookie.value
                });
            if found {
                Ok(())
            } else {
                Err(ExchangeError::Rejected)
            }
        })
        .await
        .map_err(|_| ExchangeError::Rejected)?
    }
    fn finish(&self, generation: u64) {
        self.state.flows.finish(generation);
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::{deeplink::DeepLink, exchange::SessionCookie, flow::Flow};
    use std::{
        cell::{Cell, RefCell},
        collections::VecDeque,
    };

    struct Fake {
        reads: RefCell<VecDeque<Result<Option<String>, CookieReadError>>>,
        current: Cell<bool>,
        cancel_on_redeem: bool,
        redeem_error: bool,
        redeemed_codes: RefCell<Vec<String>>,
        installs: Cell<usize>,
        finished: RefCell<Vec<u64>>,
        navigations: RefCell<Vec<Url>>,
    }

    impl Fake {
        fn new(reads: Vec<Result<Option<String>, CookieReadError>>) -> Self {
            Self {
                reads: RefCell::new(reads.into()),
                current: Cell::new(true),
                cancel_on_redeem: false,
                redeem_error: false,
                redeemed_codes: RefCell::default(),
                installs: Cell::new(0),
                finished: RefCell::default(),
                navigations: RefCell::default(),
            }
        }

        fn run(&self, snapshot: Option<&str>) -> FlowOutcome {
            let flow = Flow {
                generation: 7,
                verifier: "verifier".into(),
                state: "state".into(),
                challenge: "challenge".into(),
                cookie_snapshot: snapshot.map(str::to_owned),
            };
            let link = DeepLink {
                code: "the-link-code".into(),
                state: flow.state.clone(),
            };
            let outcome = tauri::async_runtime::block_on(complete_flow(&flow, &link, self));
            if let Some(url) = navigation_for(&outcome, &origin()) {
                self.navigations.borrow_mut().push(url);
            }
            outcome
        }
    }

    impl FlowDeps for Fake {
        async fn session_cookie(&self) -> Result<Option<String>, CookieReadError> {
            self.reads
                .borrow_mut()
                .pop_front()
                .expect("unexpected cookie read")
        }
        async fn redeem(&self, code: &str, _: &Flow) -> Result<Vec<SessionCookie>, ExchangeError> {
            self.redeemed_codes.borrow_mut().push(code.to_owned());
            if self.cancel_on_redeem {
                self.current.set(false);
            }
            if self.redeem_error {
                return Err(ExchangeError::Rejected);
            }
            Ok(vec![SessionCookie {
                name: "better-auth.session_token".into(),
                value: "installed".into(),
                host: "fernlife.site".into(),
                path: "/".into(),
                secure: true,
                http_only: true,
                same_site: Some("lax".into()),
                expires: None,
            }])
        }
        fn is_current(&self, generation: u64) -> bool {
            generation == 7 && self.current.get()
        }
        async fn install(&self, _: &[SessionCookie]) -> Result<(), ExchangeError> {
            self.installs.set(self.installs.get() + 1);
            Ok(())
        }
        fn finish(&self, generation: u64) {
            self.finished.borrow_mut().push(generation);
            self.current.set(false);
        }
    }

    fn origin() -> Url {
        Url::parse("https://fernlife.site").unwrap()
    }
    fn cookie(value: Option<&str>) -> Result<Option<String>, CookieReadError> {
        Ok(value.map(str::to_owned))
    }

    #[test]
    fn cookie_changed_before_exchange_discards_without_redeeming() {
        let fake = Fake::new(vec![cookie(Some("changed"))]);
        assert_eq!(fake.run(None), FlowOutcome::Discarded);
        assert!(fake.redeemed_codes.borrow().is_empty());
        assert_eq!(fake.installs.get(), 0);
        assert!(fake.navigations.borrow().is_empty());
    }

    #[test]
    fn password_login_and_sign_out_during_exchange_discard_response() {
        for (before, after) in [
            (None, Some("password-session")),
            (Some("old-session"), None),
        ] {
            let fake = Fake::new(vec![cookie(before), cookie(after)]);
            assert_eq!(fake.run(before), FlowOutcome::Discarded);
            assert_eq!(fake.redeemed_codes.borrow().len(), 1);
            assert_eq!(fake.installs.get(), 0);
            assert!(fake.navigations.borrow().is_empty());
        }
    }

    #[test]
    fn cancelled_or_superseded_during_exchange_never_installs_or_navigates() {
        let mut fake = Fake::new(vec![cookie(None), cookie(None)]);
        fake.cancel_on_redeem = true;
        assert_eq!(fake.run(None), FlowOutcome::Discarded);
        assert_eq!(fake.installs.get(), 0);
        assert!(fake.navigations.borrow().is_empty());
    }

    #[test]
    fn failed_cookie_read_fails_closed_before_redeeming() {
        let fake = Fake::new(vec![Err(CookieReadError)]);
        assert_eq!(fake.run(None), FlowOutcome::Failed);
        assert!(fake.redeemed_codes.borrow().is_empty());
        assert_eq!(fake.installs.get(), 0);
        assert_eq!(*fake.navigations.borrow(), vec![failed_url(&origin())]);
    }

    #[test]
    fn wrong_installed_value_is_a_failure() {
        let fake = Fake::new(vec![cookie(None), cookie(None), cookie(Some("wrong"))]);
        assert_eq!(fake.run(None), FlowOutcome::Failed);
        assert_eq!(fake.installs.get(), 1);
        assert_eq!(*fake.navigations.borrow(), vec![failed_url(&origin())]);
    }

    #[test]
    fn valid_flow_redeems_link_code_installs_once_reads_back_and_finishes() {
        let fake = Fake::new(vec![cookie(None), cookie(None), cookie(Some("installed"))]);
        assert_eq!(fake.run(None), FlowOutcome::Installed);
        assert_eq!(*fake.redeemed_codes.borrow(), vec!["the-link-code"]);
        assert_eq!(fake.installs.get(), 1);
        assert_eq!(*fake.finished.borrow(), vec![7]);
        assert_eq!(
            *fake.navigations.borrow(),
            vec![origin().join("/today").unwrap()]
        );
    }

    #[test]
    fn rejected_exchange_while_current_fails_and_cookie_change_discards_even_when_rejected() {
        let mut fake = Fake::new(vec![cookie(None), cookie(None)]);
        fake.redeem_error = true;
        assert_eq!(fake.run(None), FlowOutcome::Failed);
        let mut changed = Fake::new(vec![cookie(None), cookie(Some("password-session"))]);
        changed.redeem_error = true;
        assert_eq!(changed.run(None), FlowOutcome::Discarded);
        assert!(changed.navigations.borrow().is_empty());
    }

    #[test]
    fn urls_round_trip_next_and_only_current_outcomes_navigate() {
        let next = "/desktop/confirm?c=a_b&s=state";
        let auth = auth_url(&origin(), next);
        assert_eq!(auth.path(), "/auth");
        assert_eq!(
            auth.query_pairs().into_owned().collect::<Vec<_>>(),
            vec![("next".into(), next.into())]
        );
        assert_eq!(
            failed_url(&origin()).as_str(),
            "https://fernlife.site/auth?desktop=failed"
        );
        assert_eq!(
            navigation_for(&FlowOutcome::Installed, &origin()),
            Some(origin().join("/today").unwrap())
        );
        assert_eq!(
            navigation_for(&FlowOutcome::Failed, &origin()),
            Some(failed_url(&origin()))
        );
        assert_eq!(navigation_for(&FlowOutcome::Discarded, &origin()), None);
    }

    #[test]
    fn session_snapshot_uses_exact_cookie_name_host_and_root_path() {
        let cookie =
            |name, host, path, value| Cookie::build((name, value)).domain(host).path(path).build();
        let mut cookies = vec![
            cookie("unrelated", "fernlife.site", "/", "ignored"),
            cookie("better-auth.session_token", "other.site", "/", "ignored"),
            cookie(
                "better-auth.session_token",
                "fernlife.site",
                "/auth",
                "ignored",
            ),
        ];
        assert!(
            session_value_from_cookies(&cookies, "fernlife.site")
                .unwrap()
                .is_none()
        );
        cookies.push(cookie(
            "__Secure-better-auth.session_token",
            "fernlife.site",
            "/",
            "value",
        ));
        assert_eq!(
            session_value_from_cookies(&cookies, "fernlife.site")
                .unwrap()
                .as_deref(),
            Some("value")
        );
        cookies.push(cookie(
            "better-auth.session_token",
            "fernlife.site",
            "/",
            "another",
        ));
        assert!(session_value_from_cookies(&cookies, "fernlife.site").is_err());
    }

    #[test]
    fn initialization_script_guards_origin_and_frame_before_exposing_unready_object() {
        let script = initialization_script(&origin(), "0.1.0");
        assert!(script.starts_with(
            "(()=>{if(window.self!==window.top||location.origin!==\"https://fernlife.site\")return;"
        ));
        assert!(script.contains("window[\"fernDesktop\"]={version:\"0.1.0\",ready:false}"));
        assert!(!script.contains("token"));
    }

    #[test]
    fn cancelled_navigation_completion_cannot_rotate_a_token() {
        let mut doc = DocumentState::default();
        doc.loading = true;
        let first = doc
            .finish_load(true)
            .expect("committed document receives token");
        assert!(doc.tokens.matches(&first));
        assert!(doc.finish_load(true).is_none());
        assert!(doc.tokens.matches(&first));
        doc.invalidate();
        assert!(!doc.tokens.matches(&first));
        doc.loading = true;
        let next = doc
            .finish_load(true)
            .expect("replacement receives new token");
        assert_ne!(next, first);
    }

    #[test]
    fn token_rotation_and_document_invalidation() {
        let mut tokens = TokenStore::default();
        let first = tokens.rotate();
        assert!(tokens.matches(&first));
        let second = tokens.rotate();
        assert_ne!(first, second);
        assert!(!tokens.matches(&first));
        assert!(tokens.matches(&second));
        apply_document_event(&mut tokens, DocumentEvent::CancelledSentinel);
        assert!(tokens.matches(&second));
        apply_document_event(&mut tokens, DocumentEvent::Replacement);
        assert!(!tokens.matches(&second));
    }
    #[test]
    fn only_the_exact_calendar_uri_is_a_calendar_return() {
        assert!(is_calendar_return(&Url::parse("fern://calendar").unwrap()));
        for other in [
            "fern://calendar/",
            "fern://calendar?x=1",
            "fern://calendar#a",
            "fern://calendar.evil",
            "fern://auth",
            "https://fernlife.site/",
        ] {
            assert!(!is_calendar_return(&Url::parse(other).unwrap()), "{other}");
        }
    }

    #[test]
    fn a_cancel_after_the_job_is_queued_but_before_it_runs_blocks_the_write() {
        use std::sync::atomic::{AtomicBool, Ordering};
        let current = Arc::new(AtomicBool::new(true));
        let wrote = Arc::new(AtomicBool::new(false));
        let (flag, mark) = (Arc::clone(&current), Arc::clone(&wrote));
        let result = write_if_current(
            |job| {
                // The job is queued; the user then starts a new sign-in before the UI thread gets to it.
                flag.store(false, Ordering::SeqCst);
                std::thread::spawn(job);
                Ok(())
            },
            {
                let current = Arc::clone(&current);
                move || current.load(Ordering::SeqCst)
            },
            move || {
                mark.store(true, Ordering::SeqCst);
                Ok(())
            },
        );
        assert!(result.is_err());
        assert!(!wrote.load(Ordering::SeqCst), "the cookie must not be written");
    }

    #[test]
    fn a_still_current_job_writes_once_and_reports_success() {
        use std::sync::atomic::{AtomicUsize, Ordering};
        let writes = Arc::new(AtomicUsize::new(0));
        let count = Arc::clone(&writes);
        let result = write_if_current(
            |job| {
                std::thread::spawn(job);
                Ok(())
            },
            || true,
            move || {
                count.fetch_add(1, Ordering::SeqCst);
                Ok(())
            },
        );
        assert!(result.is_ok());
        assert_eq!(writes.load(Ordering::SeqCst), 1);
    }

    #[test]
    fn a_dispatch_failure_is_a_rejection_and_nothing_is_written() {
        let result = write_if_current(
            |_job| Err(ExchangeError::Rejected),
            || true,
            || panic!("must not write"),
        );
        assert!(result.is_err());
    }
}
