use base64::{Engine, engine::general_purpose::URL_SAFE_NO_PAD};
use sha2::{Digest, Sha256};
use std::{
    sync::Mutex,
    time::{Duration, Instant},
};

const FLOW_LIFETIME: Duration = Duration::from_secs(5 * 60);

#[derive(Clone)]
pub(crate) struct Flow {
    pub(crate) generation: u64,
    pub(crate) verifier: String,
    pub(crate) state: String,
    pub(crate) challenge: String,
    pub(crate) cookie_snapshot: Option<String>,
}

struct PendingFlow {
    flow: Flow,
    expires_at: Instant,
    claimed: bool,
}

#[derive(Default)]
struct FlowState {
    generation: u64,
    active: Option<PendingFlow>,
}

impl FlowState {
    fn active_at(&mut self, now: Instant) -> Option<&mut PendingFlow> {
        if self
            .active
            .as_ref()
            .is_some_and(|pending| now >= pending.expires_at)
        {
            self.active = None;
        }
        self.active.as_mut()
    }
}

pub(crate) struct FlowManager {
    state: Mutex<FlowState>,
    clock: Box<dyn Fn() -> Instant + Send + Sync>,
}

impl Default for FlowManager {
    fn default() -> Self {
        Self::new()
    }
}

impl FlowManager {
    pub(crate) fn new() -> Self {
        Self::with_clock(Instant::now)
    }

    pub(crate) fn with_clock(clock: impl Fn() -> Instant + Send + Sync + 'static) -> Self {
        Self {
            state: Mutex::new(FlowState::default()),
            clock: Box::new(clock),
        }
    }

    pub(crate) fn start(&self, cookie_snapshot: Option<String>) -> Flow {
        let verifier = random_token::<32>();
        let state = random_token::<16>();
        let challenge = s256(&verifier);
        let mut inner = self.state.lock().expect("flow state mutex poisoned");
        inner.generation = inner
            .generation
            .checked_add(1)
            .expect("flow generation exhausted");
        let flow = Flow {
            generation: inner.generation,
            verifier,
            state,
            challenge,
            cookie_snapshot,
        };
        inner.active = Some(PendingFlow {
            flow: flow.clone(),
            expires_at: (self.clock)() + FLOW_LIFETIME,
            claimed: false,
        });
        flow
    }

    pub(crate) fn claim(&self, state: &str) -> Option<Flow> {
        let mut inner = self.state.lock().expect("flow state mutex poisoned");
        let pending = inner.active_at((self.clock)())?;
        if pending.claimed || pending.flow.state != state {
            return None;
        }
        // Keep the generation current while redemption is in progress, but disallow another claim.
        pending.claimed = true;
        Some(pending.flow.clone())
    }

    pub(crate) fn finish(&self, generation: u64) {
        let mut inner = self.state.lock().expect("flow state mutex poisoned");
        if inner
            .active
            .as_ref()
            .is_some_and(|pending| pending.flow.generation == generation)
        {
            inner.active = None;
        }
    }

    pub(crate) fn cancel(&self) {
        self.state.lock().expect("flow state mutex poisoned").active = None;
    }

    pub(crate) fn is_current(&self, generation: u64) -> bool {
        let mut inner = self.state.lock().expect("flow state mutex poisoned");
        inner
            .active_at((self.clock)())
            .is_some_and(|pending| pending.flow.generation == generation)
    }
}

fn random_token<const N: usize>() -> String {
    let mut bytes = [0u8; N];
    getrandom::fill(&mut bytes).expect("operating system random generator unavailable");
    URL_SAFE_NO_PAD.encode(bytes)
}

fn s256(verifier: &str) -> String {
    URL_SAFE_NO_PAD.encode(Sha256::digest(verifier.as_bytes()))
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::sync::Arc;
    use std::sync::atomic::{AtomicU64, Ordering};
    use std::time::{Duration, Instant};

    #[test]
    fn cold_start_has_no_flow_to_claim() {
        let manager = FlowManager::new();
        assert!(manager.claim("unrelated-state").is_none());
        assert!(!manager.is_current(0));
    }

    #[test]
    fn new_start_supersedes_the_old_flow() {
        let manager = FlowManager::new();
        let first = manager.start(None);
        let second = manager.start(Some("snapshot".to_owned()));
        assert_ne!(first.generation, second.generation);
        assert!(!manager.is_current(first.generation));
        assert!(manager.is_current(second.generation));
        assert!(manager.claim(&first.state).is_none());
        assert_eq!(second.cookie_snapshot.as_deref(), Some("snapshot"));
        assert!(first.cookie_snapshot.is_none());
        manager.finish(first.generation);
        assert!(manager.is_current(second.generation));
    }

    #[test]
    fn claim_succeeds_once_and_remains_current_until_finish() {
        let manager = FlowManager::new();
        let flow = manager.start(None);
        let claim = manager.claim(&flow.state).expect("matching pending flow");
        assert_eq!(claim.generation, flow.generation);
        assert_eq!(claim.verifier, flow.verifier);
        assert_eq!(claim.challenge, flow.challenge);
        assert!(manager.claim(&flow.state).is_none());
        assert!(manager.is_current(flow.generation));
        manager.finish(flow.generation);
        assert!(!manager.is_current(flow.generation));
    }

    #[test]
    fn cancel_invalidates_an_in_flight_claim() {
        let manager = FlowManager::new();
        let flow = manager.start(None);
        assert!(manager.claim(&flow.state).is_some());
        assert!(manager.is_current(flow.generation));
        manager.cancel();
        assert!(!manager.is_current(flow.generation));
        assert!(manager.claim(&flow.state).is_none());
    }

    #[test]
    fn wrong_state_does_not_consume_the_flow() {
        let manager = FlowManager::new();
        let flow = manager.start(None);
        assert!(manager.claim("wrong-state").is_none());
        assert!(manager.is_current(flow.generation));
        assert!(manager.claim(&flow.state).is_some());
    }

    #[test]
    fn expires_after_five_minutes_even_during_a_claim() {
        let start = Instant::now();
        let elapsed = Arc::new(AtomicU64::new(0));
        let clock = Arc::clone(&elapsed);
        let manager = FlowManager::with_clock(move || {
            start + Duration::from_secs(clock.load(Ordering::Relaxed))
        });
        let flow = manager.start(None);
        elapsed.store(299, Ordering::Relaxed);
        assert!(manager.is_current(flow.generation));
        assert!(manager.claim(&flow.state).is_some());
        elapsed.store(300, Ordering::Relaxed);
        assert!(!manager.is_current(flow.generation));

        let second = manager.start(None);
        elapsed.store(601, Ordering::Relaxed);
        assert!(manager.claim(&second.state).is_none());
        assert!(!manager.is_current(second.generation));
    }

    #[test]
    fn computes_the_rfc_7636_s256_challenge_without_padding() {
        let verifier = "dBjftJeZ4CVP-mB92K27uhbUJU1p1r_wW1gFWFOEjXk";
        assert_eq!(
            s256(verifier),
            "E9Melhoa2OwvFrEMTJguCHaoeK1t8URWbuGJSstw-cM"
        );
        let flow = FlowManager::new().start(None);
        assert_eq!(flow.verifier.len(), 43);
        assert_eq!(flow.state.len(), 22);
        assert_eq!(flow.challenge, s256(&flow.verifier));
    }

    #[test]
    fn concurrent_claims_have_exactly_one_winner() {
        let manager = FlowManager::new();
        let flow = manager.start(None);
        let wins = std::thread::scope(|scope| {
            let first = scope.spawn(|| manager.claim(&flow.state).is_some());
            let second = scope.spawn(|| manager.claim(&flow.state).is_some());
            [first.join().unwrap(), second.join().unwrap()]
        });
        assert_eq!(wins.into_iter().filter(|won| *won).count(), 1);
    }
}
