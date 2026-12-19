use crate::consts::{DEBUG_ORIGIN, RELEASE_ORIGIN};
use url::Url;

pub(crate) fn origin_for(debug: bool) -> Url {
    Url::parse(if debug { DEBUG_ORIGIN } else { RELEASE_ORIGIN })
        .expect("configured Fern origin must be a valid URL")
}

pub(crate) fn configured() -> Url {
    origin_for(cfg!(debug_assertions))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn uses_localhost_in_debug_and_fern_in_release() {
        assert_eq!(origin_for(true).as_str(), "http://localhost:3000/");
        let release = origin_for(false);
        assert_eq!(release.scheme(), "https");
        assert_eq!(release.host_str(), Some("fernlife.site"));
    }
}
