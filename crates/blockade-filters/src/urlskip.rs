//! `$urlskip`: go straight to the address inside a tracking link (DESIGN.md
//! section 23).
//!
//! declarativeNetRequest can move text from one address into another, but it
//! cannot decode it, and nearly every such link carries an encoded address.
//! So these filters go into the content data: the extension sends a matching
//! navigation to a page of its own, which takes the steps.

use crate::convert::{base_condition, resource_types, ConvertOptions};
use crate::network::{Modifier, NetworkFilter, Party, Pattern};
use crate::popup::valid_js_regex;
use blockade_dnr::{Condition, ResourceType};
use serde::Serialize;

#[derive(Debug, Clone, Default, PartialEq, Eq, Hash, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct UrlSkipRule {
    /// `@@||host^$urlskip`: links on these hosts are left alone. Only `to` is set then.
    #[serde(skip_serializing_if = "std::ops::Not::not")]
    pub allow: bool,
    /// The link's address: on these hosts or their subdomains, and not on those.
    #[serde(skip_serializing_if = "Vec::is_empty")]
    pub to: Vec<String>,
    #[serde(skip_serializing_if = "Vec::is_empty")]
    pub not_to: Vec<String>,
    /// In declarativeNetRequest's urlFilter syntax.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub url_filter: Option<String>,
    /// In RE2 syntax, as for network rules.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub regex: Option<String>,
    #[serde(skip_serializing_if = "std::ops::Not::not")]
    pub match_case: bool,
    /// uBlock Origin's steps, in order.
    #[serde(skip_serializing_if = "Vec::is_empty")]
    pub steps: Vec<String>,
}

/// Converts a `$urlskip` filter. The flag says that a `-blocked` step was left
/// out: links to a blocked site are not followed here (section 23).
pub fn convert_urlskip(f: &NetworkFilter, o: &ConvertOptions) -> Result<(UrlSkipRule, bool), String> {
    let Some(Modifier::UrlSkip(value)) = &f.modifier else { return Err("modifier-misplaced".into()) };
    if !o.trusted {
        return Err("untrusted:urlskip".into());
    }
    if resource_types(f)?.is_some_and(|t| !t.contains(&ResourceType::MainFrame)) {
        return Err("urlskip-not-document".into());
    }
    if !f.domains.is_empty() || f.party == Some(Party::Third) || f.header.is_some() || !f.methods.is_empty() || !f.not_methods.is_empty() {
        return Err("urlskip-condition-unsupported".into());
    }
    if f.exception {
        return match (&f.pattern, value) {
            (Pattern::Host(h), None) if f.to.is_empty() => Ok((UrlSkipRule { allow: true, to: vec![h.clone()], ..UrlSkipRule::default() }, false)),
            _ => Err("urlskip-exception-unsupported".into()),
        };
    }
    let mut steps: Vec<String> = Vec::new();
    let mut blocked = false;
    for step in split_steps(value.as_deref().unwrap_or_default()) {
        if step == "-blocked" {
            blocked = true;
        } else if valid_step(&step) {
            steps.push(step);
        } else {
            return Err("urlskip-invalid".into());
        }
    }
    if steps.is_empty() {
        return Err("urlskip-invalid".into());
    }
    let Condition { url_filter, regex_filter, request_domains, excluded_request_domains, .. } = base_condition(f)?;
    if url_filter.is_none() && regex_filter.is_none() && request_domains.is_none() {
        return Err("pattern-too-broad".into());
    }
    Ok((
        UrlSkipRule {
            allow: false,
            to: request_domains.unwrap_or_default(),
            not_to: excluded_request_domains.unwrap_or_default(),
            match_case: f.match_case,
            url_filter,
            regex: regex_filter,
            steps,
        },
        blocked,
    ))
}

/// Steps are separated by spaces; uBlock Origin has no way to write a space inside one.
fn split_steps(value: &str) -> Vec<String> {
    value.split(' ').filter(|s| !s.is_empty()).map(str::to_string).collect()
}

fn valid_step(s: &str) -> bool {
    match s.as_bytes().first() {
        Some(b'?') => s.len() > 1,
        Some(b'&') => s[1..].parse::<u32>().is_ok_and(|n| n > 0),
        Some(b'/') => s.len() > 2 && s.ends_with('/') && s.contains('(') && valid_js_regex(&s[1..s.len() - 1]),
        _ => matches!(s, "#" | "+https" | "-base64" | "-safebase64" | "-uricomponent"),
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::network::parse;
    use crate::resources::Resources;

    fn conv(line: &str, trusted: bool) -> Result<(UrlSkipRule, bool), String> {
        convert_urlskip(&parse(line).unwrap(), &ConvertOptions { priority_offset: 0, trusted, resources: &Resources::default() })
    }
    fn json(line: &str) -> String {
        serde_json::to_string(&conv(line, true).unwrap().0).unwrap()
    }

    #[test]
    fn conditions_and_steps() {
        assert_eq!(json("||go.example/out?url=$urlskip=?url"), r#"{"urlFilter":"||go.example/out?url=","steps":["?url"]}"#);
        assert_eq!(json("||go.example^$doc,urlskip=?u -base64 +https"), r#"{"to":["go.example"],"steps":["?u","-base64","+https"]}"#);
        assert_eq!(json("/t/*^url=http$doc,urlskip=?url,to=a.example|b.example"), r#"{"to":["a.example","b.example"],"urlFilter":"/t/*^url=http","steps":["?url"]}"#);
        // A comma inside the regular expression.
        assert_eq!(json(r"||p.example/*/$doc,urlskip=/\.example\/[23][mst]{0,2}\/([^\/?#]+)/ -uricomponent +https"), r#"{"urlFilter":"||p.example/*/","steps":["/\\.example\\/[23][mst]{0,2}\\/([^\\/?#]+)/","-uricomponent","+https"]}"#);
        assert_eq!(json("@@||go.example^$urlskip"), r#"{"allow":true,"to":["go.example"]}"#);
        let (rule, blocked) = conv("||go.example/*^url=$urlskip=?url -blocked", true).unwrap();
        assert!(blocked && rule.steps == ["?url"]);
    }

    #[test]
    fn refused() {
        let why = |l: &str| conv(l, true).unwrap_err();
        assert_eq!(why("||a.example/x$media,urlskip=/(x)/"), "urlskip-not-document");
        assert_eq!(why("||a.example/x$urlskip=?u,domain=b.example"), "urlskip-condition-unsupported");
        assert_eq!(why("||a.example/x$urlskip=nonsense"), "urlskip-invalid");
        assert_eq!(why("||a.example/x$urlskip=/no-group/"), "urlskip-invalid");
        assert_eq!(why("||a.example/x$urlskip=&0"), "urlskip-invalid");
        assert_eq!(why("*$doc,urlskip=?u"), "pattern-too-broad");
        assert_eq!(why("@@||a.example/x$urlskip"), "urlskip-exception-unsupported");
        assert_eq!(conv("||a.example/x$urlskip=?u", false).unwrap_err(), "untrusted:urlskip");
        assert_eq!(parse("||a.example/x$urlskip").unwrap_err(), "urlskip-invalid");
    }
}
