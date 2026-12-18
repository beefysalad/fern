pub(crate) struct DeepLink {
    pub(crate) code: String,
    pub(crate) state: String,
}

pub(crate) fn parse_deeplink(raw: &str) -> Option<DeepLink> {
    // The exact prefix excludes credentials, ports, paths and other origins.
    // Both values are unpadded base64url, so escaping is unnecessary.
    let query = raw.strip_prefix("fern://auth?")?;
    let (first, second) = query.split_once('&')?;
    let (code, state) = match (first.split_once('=')?, second.split_once('=')?) {
        (("code", code), ("state", state)) | (("state", state), ("code", code)) => (code, state),
        _ => return None,
    };
    if !valid_token(code, 20) || !valid_token(state, 16) {
        return None;
    }
    Some(DeepLink {
        code: code.to_owned(),
        state: state.to_owned(),
    })
}

fn valid_token(value: &str, minimum: usize) -> bool {
    (minimum..=128).contains(&value.len())
        && value
            .bytes()
            .all(|byte| byte.is_ascii_alphanumeric() || byte == b'-' || byte == b'_')
}

#[cfg(test)]
mod tests {
    use super::*;

    const CODE: &str = "abcdefghijklmnopqrstuvwxyz0123456789_-ABCDE";
    const STATE: &str = "some_random-state_1234";

    #[test]
    fn accepts_the_exact_handoff_url_in_either_parameter_order() {
        for url in [
            format!("fern://auth?code={CODE}&state={STATE}"),
            format!("fern://auth?state={STATE}&code={CODE}"),
        ] {
            let link = parse_deeplink(&url).expect("valid link");
            assert_eq!(link.code, CODE);
            assert_eq!(link.state, STATE);
        }
    }

    #[test]
    fn rejects_wrong_scheme_host_path_or_authority() {
        for prefix in [
            "https://auth",
            "fern://other",
            "fern://auth/",
            "fern://auth/callback",
            "fern://auth:80",
            "fern://user@auth",
            "fern://auth.evil",
            "fern:/auth",
        ] {
            assert!(parse_deeplink(&format!("{prefix}?code={CODE}&state={STATE}")).is_none());
        }
        assert!(
            parse_deeplink(&format!("fern://auth?code={CODE}&state={STATE}#fragment")).is_none()
        );
    }

    #[test]
    fn rejects_missing_extra_and_duplicate_parameters() {
        for query in [
            format!("code={CODE}"),
            format!("state={STATE}"),
            format!("code={CODE}&state={STATE}&extra=x"),
            format!("code={CODE}&state={STATE}&code={CODE}"),
            format!("state={STATE}&code={CODE}&state={STATE}"),
            format!("code={CODE}&code={CODE}"),
            format!("code={CODE}&state={STATE}&"),
            format!("code={CODE}&unknown={STATE}"),
        ] {
            assert!(parse_deeplink(&format!("fern://auth?{query}")).is_none());
        }
    }

    #[test]
    fn rejects_bad_characters_and_values_outside_the_lengths() {
        for code in [
            "a".repeat(19),
            "a".repeat(129),
            format!("{CODE}+"),
            format!("{CODE}="),
            format!("{CODE}%20"),
        ] {
            assert!(parse_deeplink(&format!("fern://auth?code={code}&state={STATE}")).is_none());
        }
        for state in [
            "a".repeat(15),
            "a".repeat(129),
            format!("{STATE}/"),
            format!("{STATE} "),
            format!("{STATE}\n"),
        ] {
            assert!(parse_deeplink(&format!("fern://auth?code={CODE}&state={state}")).is_none());
        }
        for (code_len, state_len) in [(20, 16), (128, 128)] {
            let code = "a".repeat(code_len);
            let state = "b".repeat(state_len);
            assert!(parse_deeplink(&format!("fern://auth?code={code}&state={state}")).is_some());
        }
    }
}
