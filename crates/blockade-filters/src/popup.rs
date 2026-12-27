//! Popup filters (`$popup`, and the popup part of `$all`): DESIGN.md section 22.
//!
//! declarativeNetRequest knows requests, not tabs, so it has no popup type.
//! These rules go into the content data, and the extension's worker checks a
//! tab against them when a page opens it. They look like a rule condition, but
//! `from` is the document that opened the tab, which declarativeNetRequest
//! cannot see for a navigation.

use crate::convert::{base_condition, priority, ConvertOptions};
use crate::network::{NetworkFilter, Pattern};
use blockade_dnr::{Condition, DomainType};
use serde::Serialize;

#[derive(Debug, Clone, Default, PartialEq, Eq, Hash, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct PopupRule {
    /// The same steps as network rules (DESIGN.md section 6): 10 block, 20 exception, 30 important; user filters +100.
    pub priority: u32,
    /// An exception (`@@…$popup`).
    #[serde(skip_serializing_if = "std::ops::Not::not")]
    pub allow: bool,
    /// The address the tab opens: on these hosts or their subdomains, and not on those.
    #[serde(skip_serializing_if = "Vec::is_empty")]
    pub to: Vec<String>,
    #[serde(skip_serializing_if = "Vec::is_empty")]
    pub not_to: Vec<String>,
    /// In declarativeNetRequest's urlFilter syntax.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub url_filter: Option<String>,
    /// A JavaScript regular expression, as in uBlock Origin.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub regex: Option<String>,
    #[serde(skip_serializing_if = "std::ops::Not::not")]
    pub match_case: bool,
    /// `domain=`: the document that opened the tab.
    #[serde(skip_serializing_if = "Vec::is_empty")]
    pub from: Vec<String>,
    #[serde(skip_serializing_if = "Vec::is_empty")]
    pub not_from: Vec<String>,
    /// Some(true): only when another site opens it (`3p`); Some(false): only the same site (`1p`).
    #[serde(skip_serializing_if = "Option::is_none")]
    pub third_party: Option<bool>,
}

/// Converts the popup part of a filter; None if it has none.
pub fn convert_popup(f: &NetworkFilter, o: &ConvertOptions) -> Result<Option<PopupRule>, String> {
    if !f.popup {
        return Ok(None);
    }
    // A tab being opened has no method or response headers to look at, and modifiers change requests.
    if f.modifier.is_some() {
        return Err("popup-modifier".into());
    }
    if f.header.is_some() || !f.methods.is_empty() || !f.not_methods.is_empty() {
        return Err("popup-condition-unsupported".into());
    }
    let (c, regex) = match &f.pattern {
        Pattern::Regex(r) => {
            // The browser's JavaScript engine runs these, and it backtracks: a
            // hostile list could hang the worker with one expression.
            if !o.trusted {
                return Err("untrusted:popup-regex".into());
            }
            if !valid_js_regex(r) {
                return Err("regex-invalid".into());
            }
            (base_condition(&NetworkFilter { pattern: Pattern::Any, ..f.clone() })?, Some(r.clone()))
        }
        _ => (base_condition(f)?, None),
    };
    let Condition { url_filter, request_domains, excluded_request_domains, initiator_domains, excluded_initiator_domains, domain_type, .. } = c;
    if !f.exception && url_filter.is_none() && regex.is_none() && request_domains.is_none() && initiator_domains.is_none() {
        return Err("pattern-too-broad".into());
    }
    let step = if f.exception {
        priority::EXCEPTION
    } else if f.important {
        priority::IMPORTANT_BLOCK
    } else {
        priority::BLOCK
    };
    Ok(Some(PopupRule {
        priority: o.priority_offset + step,
        allow: f.exception,
        to: request_domains.unwrap_or_default(),
        not_to: excluded_request_domains.unwrap_or_default(),
        match_case: f.match_case && (url_filter.is_some() || regex.is_some()),
        url_filter,
        regex,
        from: initiator_domains.unwrap_or_default(),
        not_from: excluded_initiator_domains.unwrap_or_default(),
        third_party: domain_type.map(|d| d == DomainType::ThirdParty),
    }))
}

/// The `regex` crate has no lookaround, JavaScript has: with each lookaround
/// group read as a plain group, the rest of the syntax is checked.
pub(crate) fn valid_js_regex(r: &str) -> bool {
    let plain = r.replace("(?<=", "(?:").replace("(?<!", "(?:").replace("(?=", "(?:").replace("(?!", "(?:");
    regex::Regex::new(&plain).is_ok()
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::network::parse;
    use crate::resources::Resources;

    fn conv(line: &str, trusted: bool) -> Result<Option<PopupRule>, String> {
        convert_popup(&parse(line).unwrap(), &ConvertOptions { priority_offset: 0, trusted, resources: &Resources::default() })
    }
    fn json(line: &str) -> String {
        serde_json::to_string(&conv(line, true).unwrap().unwrap()).unwrap()
    }

    #[test]
    fn conditions() {
        assert_eq!(json("||ads.example^$popup"), r#"{"priority":10,"to":["ads.example"]}"#);
        assert_eq!(json("||ads.example/go/$popup,3p"), r#"{"priority":10,"urlFilter":"||ads.example/go/","thirdParty":true}"#);
        assert_eq!(json("@@||ads.example^$popup,domain=a.example|~b.a.example"), r#"{"priority":20,"allow":true,"to":["ads.example"],"from":["a.example"],"notFrom":["b.a.example"]}"#);
        assert_eq!(json("*$popup,domain=a.example,denyallow=ok.example"), r#"{"priority":10,"notTo":["ok.example"],"from":["a.example"]}"#);
        assert_eq!(json("||ads.example^$popup,important"), r#"{"priority":30,"to":["ads.example"]}"#);
        assert_eq!(json("||ads.example^$all"), r#"{"priority":10,"to":["ads.example"]}"#);
        assert_eq!(json(r"/^https:\/\/[a-z]+(?=x)/$popup,match-case,1p"), r#"{"priority":10,"regex":"^https:\\/\\/[a-z]+(?=x)","matchCase":true,"thirdParty":false}"#);
        assert_eq!(conv("||ads.example^$script", true), Ok(None));
    }

    #[test]
    fn refused() {
        let why = |l: &str| conv(l, true).unwrap_err();
        assert_eq!(why("$popup,3p"), "pattern-too-broad");
        assert_eq!(why("||a.example^$popup,domain=~b.*"), "domain-negated-entity");
        assert_eq!(why("||a.example^$popup,method=post"), "popup-condition-unsupported");
        assert_eq!(why("||a.example^$popup,redirect=noopjs"), "popup-modifier");
        assert_eq!(why("/a(b/$popup"), "regex-invalid");
        assert_eq!(why("/a(?=b/$popup"), "regex-invalid");
        assert_eq!(conv("/ab+c/$popup", false).unwrap_err(), "untrusted:popup-regex");
        assert!(conv("||a.example^$popup", false).is_ok());
    }
}
