//! `$redirect-rule`: "if something blocks this request, answer it with this
//! resource instead" (DESIGN.md section 5, "Redirect rules").
//!
//! declarativeNetRequest has no rule that depends on another rule. So the
//! compiler looks up the blocks of the same lists and writes a redirect for
//! the requests that both match: the filter's condition and the block's,
//! combined. Where the two cannot be combined exactly there is no redirect,
//! and the request stays blocked. Nothing is ever redirected that would not
//! have been blocked.
//!
//! - A filter tied to an address (`||host/path$…`) is combined with every
//!   block of that host, its parents and its subdomains.
//! - A filter without one (`*$script,domain=site`) would need a copy of every
//!   blocked host (94,000 in core) per resource. It is combined with the
//!   blocked hosts the lists treat specially elsewhere (an exception, a
//!   redirect): the ones whose absence is known to break pages.
//! - `@@…$redirect-rule` becomes a block above the redirects.

use crate::convert::{base_condition, priority, redirect_step, redirect_to, resource_types, ConvertOptions, Draft};
use crate::network::{Modifier, NetworkFilter, Pattern};
use crate::{SourceRef, SourcedDraft};
use blockade_dnr::{Action, ActionType, Condition, ResourceType};
use std::collections::{BTreeMap, BTreeSet, HashSet};

/// The blocks of a compile, arranged for combining.
pub struct Blocks {
    /// Blocks on hosts alone: (priority, condition without the hosts) -> hosts.
    hosts: BTreeMap<(u32, Condition), BTreeSet<String>>,
    /// Every other block that can be combined.
    others: Vec<(u32, Condition)>,
}

impl Blocks {
    pub fn new<'a>(drafts: impl Iterator<Item = &'a Draft>) -> Self {
        let mut b = Blocks { hosts: BTreeMap::new(), others: Vec::new() };
        for d in drafts {
            let c = &d.condition;
            // A block on response headers happens after the request was sent; regexes have a budget of their own.
            if d.action.kind != ActionType::Block || c.response_headers.is_some() || c.regex_filter.is_some() {
                continue;
            }
            if c.request_domains.is_some() && c.url_filter.is_none() {
                let mut key = c.clone();
                let hosts = key.request_domains.take().unwrap_or_default();
                b.hosts.entry((d.priority, key)).or_default().extend(hosts);
            } else {
                b.others.push((d.priority, c.clone()));
            }
        }
        b
    }
}

/// The hosts that exceptions and redirects of these filters name, with their parents.
pub fn known_hosts<'a>(filters: impl Iterator<Item = &'a NetworkFilter>) -> HashSet<String> {
    let mut out = HashSet::new();
    for f in filters {
        if !f.exception && !matches!(f.modifier, Some(Modifier::Redirect(_) | Modifier::RedirectRule(_))) {
            continue;
        }
        let from_pattern = match &f.pattern {
            Pattern::Host(h) => Some(h.as_str()),
            Pattern::UrlFilter(u) => anchored_host(u),
            _ => None,
        };
        for h in from_pattern.into_iter().chain(f.to.include.iter().map(String::as_str)) {
            let mut rest = h;
            loop {
                out.insert(rest.to_string());
                match rest.split_once('.') {
                    Some((_, parent)) if parent.contains('.') => rest = parent,
                    _ => break,
                }
            }
        }
    }
    out
}

/// The redirects (or, for an exception, the blocks above them) of `$redirect-rule` filters.
pub struct Converted {
    pub drafts: Vec<SourcedDraft>,
    /// Filters that gave nothing, with the reason.
    pub dropped: Vec<(SourceRef, String, bool)>,
    /// Filters without an address, combined with the known hosts only.
    pub known_only: usize,
}

pub fn convert(filters: &[(NetworkFilter, SourceRef)], blocks: &Blocks, known: &HashSet<String>, o: &ConvertOptions) -> Converted {
    let mut out = Converted { drafts: Vec::new(), dropped: Vec::new(), known_only: 0 };
    // Filters that differ only in their sites are combined once.
    type Key = (Action, u32, Condition, bool);
    let mut groups: BTreeMap<Key, (BTreeSet<String>, bool, Vec<SourceRef>)> = BTreeMap::new();
    for (f, src) in filters {
        match prepare(f, o) {
            Err(reason) => out.dropped.push((src.clone(), reason, f.exception)),
            Ok((action, step, mut c)) => {
                let sites = c.initiator_domains.take();
                let g = groups.entry((action, step, c, sites.is_some())).or_default();
                g.0.extend(sites.unwrap_or_default());
                g.1 |= f.exception;
                g.2.push(src.clone());
            }
        }
    }
    for ((action, step, mut want, limited), (sites, exception, sources)) in groups {
        if limited {
            want.initiator_domains = Some(crate::merge::prune_subdomains(sites.into_iter().collect()));
        }
        let host = address_host(&want).map(str::to_string);
        let mut conditions: Vec<(u32, Condition)> = Vec::new();
        for ((prio, rest), hosts) in &blocks.hosts {
            // Neither an address nor sites: then only the blocks that apply everywhere.
            if host.is_none() && !limited && rest.initiator_domains.is_some() {
                continue;
            }
            let list: Vec<String> = match &host {
                Some(h) => overlap(std::iter::once(h), hosts),
                None => hosts.iter().filter(|h| known.contains(*h)).cloned().collect(),
            };
            if list.is_empty() {
                continue;
            }
            let block = Condition { request_domains: Some(list), ..rest.clone() };
            conditions.extend(both(&want, &block).map(|c| (*prio, c)));
        }
        for (prio, block) in &blocks.others {
            // A block without an address ("everything third-party on this site") only
            // meets a filter that names sites itself: else each would meet all of them.
            let related = match (&host, address_host(block)) {
                (Some(h), Some(b)) => under(h, b) || under(b, h),
                (_, None) => limited && block.url_filter.is_none(),
                (None, Some(_)) => false,
            };
            if related {
                conditions.extend(both(&want, block).map(|c| (*prio, c)));
            }
        }
        if host.is_none() {
            out.known_only += sources.len();
        }
        if conditions.is_empty() {
            out.dropped.extend(sources.into_iter().map(|s| (s, "redirect-rule-no-block".to_string(), exception)));
            continue;
        }
        for (prio, condition) in widest(conditions) {
            out.drafts.push(SourcedDraft { draft: Draft { priority: prio + step, action: action.clone(), condition }, sources: sources.clone() });
        }
    }
    out
}

/// Leaves out conditions that a wider one with the same priority covers.
fn widest(all: Vec<(u32, Condition)>) -> Vec<(u32, Condition)> {
    let covered = |i: usize| {
        all.iter().enumerate().any(|(j, (p, wide))| {
            let (q, c) = &all[i];
            // Of two equal ones, the first stays.
            j != i && p == q && covers(wide, c) && (j < i || !covers(c, wide))
        })
    };
    let keep: Vec<bool> = (0..all.len()).map(|i| !covered(i)).collect();
    all.into_iter().zip(keep).filter_map(|(c, k)| k.then_some(c)).collect()
}

/// Every request that matches `c` certainly matches `wide`.
fn covers(wide: &Condition, c: &Condition) -> bool {
    let within = |w: &Option<Vec<String>>, x: &Option<Vec<String>>| match (w, x) {
        (None, _) => true,
        (Some(_), None) => false,
        (Some(w), Some(x)) => {
            let w: HashSet<&str> = w.iter().map(String::as_str).collect();
            x.iter().all(|h| std::iter::successors(Some(h.as_str()), |r| r.split_once('.').map(|(_, p)| p)).any(|p| w.contains(p)))
        }
    };
    let excludes_less = |w: &Option<Vec<String>>, x: &Option<Vec<String>>| w.iter().flatten().all(|h| x.iter().flatten().any(|y| y == h));
    (wide.url_filter.is_none() || (wide.url_filter == c.url_filter && wide.is_url_filter_case_sensitive == c.is_url_filter_case_sensitive))
        && within(&wide.initiator_domains, &c.initiator_domains)
        && within(&wide.request_domains, &c.request_domains)
        && excludes_less(&wide.excluded_initiator_domains, &c.excluded_initiator_domains)
        && excludes_less(&wide.excluded_request_domains, &c.excluded_request_domains)
        && match (&wide.resource_types, &c.resource_types) {
            (None, t) => !t.iter().flatten().any(|t| *t == ResourceType::MainFrame),
            (Some(_), None) => false,
            (Some(w), Some(x)) => x.iter().all(|t| w.contains(t)),
        }
        && (wide.request_methods.is_none() || wide.request_methods == c.request_methods)
        && excludes_less(&wide.excluded_request_methods, &c.excluded_request_methods)
        && (wide.domain_type.is_none() || wide.domain_type == c.domain_type)
}

/// What the filter does, how far above the block, and its own condition.
fn prepare(f: &NetworkFilter, o: &ConvertOptions) -> Result<(Action, u32, Condition), String> {
    if !o.trusted {
        return Err("untrusted:redirect".into());
    }
    if f.header.is_some() || matches!(f.pattern, Pattern::Regex(_)) {
        return Err("redirect-rule-condition-unsupported".into());
    }
    let mut c = base_condition(f)?;
    let types = resource_types(f)?;
    let Some(Modifier::RedirectRule(value)) = &f.modifier else { return Err("modifier-misplaced".into()) };
    if f.exception {
        // An exception for one resource lifts every redirect there: the request is still blocked.
        c.resource_types = types;
        return Ok((Action::of(ActionType::Block), priority::REDIRECT_EXCEPTION - priority::BLOCK, c));
    }
    let name = value.as_deref().unwrap_or_default();
    let (path, compatible) = o.resources.get(name).ok_or_else(|| format!("redirect-resource-unknown:{name}"))?;
    let wanted = types.unwrap_or_else(|| ResourceType::NETWORK.to_vec());
    let types: Vec<ResourceType> = wanted.into_iter().filter(|t| compatible.contains(t)).collect();
    if types.is_empty() {
        return Err("no-resource-types".into());
    }
    c.resource_types = Some(types);
    Ok((redirect_to(path), redirect_step(name), c))
}

/// The host a `||host…` pattern names, if the whole host is there.
pub(crate) fn anchored_host(url_filter: &str) -> Option<&str> {
    let rest = url_filter.strip_prefix("||")?;
    let end = rest.find(['/', '^', '*', ':', '?', '|'])?;
    (!rest[end..].starts_with('*') && rest[..end].contains('.')).then(|| &rest[..end])
}

fn address_host(c: &Condition) -> Option<&str> {
    match (&c.url_filter, &c.request_domains) {
        (Some(u), _) => anchored_host(u),
        (None, Some(d)) if d.len() == 1 => Some(&d[0]),
        _ => None,
    }
}

/// `host` is `domain` or one of its subdomains.
fn under(host: &str, domain: &str) -> bool {
    host.strip_suffix(domain).is_some_and(|r| r.is_empty() || r.ends_with('.'))
}

/// The hosts that both sets cover: of each related pair, the more specific one.
fn overlap<'a>(a: impl Iterator<Item = &'a String> + Clone, b: &BTreeSet<String>) -> Vec<String> {
    let mut out = BTreeSet::new();
    for x in a.clone() {
        let mut rest = x.as_str();
        loop {
            if b.contains(rest) {
                out.insert(x.clone());
                break;
            }
            match rest.split_once('.') {
                Some((_, parent)) => rest = parent,
                None => break,
            }
        }
    }
    let own: BTreeSet<&str> = a.map(String::as_str).collect();
    for x in b {
        let mut rest = x.as_str();
        while let Some((_, parent)) = rest.split_once('.') {
            if own.contains(parent) {
                out.insert(x.clone());
                break;
            }
            rest = parent;
        }
    }
    out.into_iter().collect()
}

/// Requests that match both conditions, or None if there are none or if one
/// condition cannot say it.
fn both(a: &Condition, b: &Condition) -> Option<Condition> {
    // Only fields the compiler writes for blocks and redirect rules.
    debug_assert!(a.regex_filter.is_none() && b.regex_filter.is_none());
    if [a, b].iter().any(|c| c.top_domains.is_some() || c.excluded_top_domains.is_some() || c.excluded_resource_types.is_some()) {
        return None;
    }
    let include = |x: &Option<Vec<String>>, y: &Option<Vec<String>>| -> Option<Option<Vec<String>>> {
        match (x, y) {
            (None, None) => Some(None),
            (Some(v), None) | (None, Some(v)) => Some(Some(v.clone())),
            (Some(x), Some(y)) => {
                let v = overlap(x.iter(), &y.iter().cloned().collect());
                (!v.is_empty()).then_some(Some(v))
            }
        }
    };
    let exclude = |x: &Option<Vec<String>>, y: &Option<Vec<String>>| -> Option<Vec<String>> {
        let all: BTreeSet<String> = x.iter().chain(y.iter()).flatten().cloned().collect();
        (!all.is_empty()).then(|| all.into_iter().collect())
    };
    let (url_filter, case) = match (&a.url_filter, &b.url_filter) {
        (None, None) => (None, None),
        (Some(u), None) => (Some(u.clone()), a.is_url_filter_case_sensitive),
        (None, Some(u)) => (Some(u.clone()), b.is_url_filter_case_sensitive),
        // Both have a pattern: only if one is the beginning of the other, which then implies it.
        (Some(x), Some(y)) => {
            if a.is_url_filter_case_sensitive != b.is_url_filter_case_sensitive {
                return None;
            }
            let u = if x == y || (x.starts_with(y.as_str()) && !y.ends_with('|')) {
                x
            } else if y.starts_with(x.as_str()) && !x.ends_with('|') {
                y
            } else {
                return None;
            };
            (Some(u.clone()), a.is_url_filter_case_sensitive)
        }
    };
    let resource_types = match (&a.resource_types, &b.resource_types) {
        // No types means every type but main_frame, on either side.
        (None, None) => None,
        (Some(t), None) | (None, Some(t)) => Some(t.iter().copied().filter(|t| *t != ResourceType::MainFrame).collect::<Vec<_>>()),
        (Some(x), Some(y)) => Some(x.iter().copied().filter(|t| y.contains(t)).collect()),
    };
    if resource_types.as_ref().is_some_and(Vec::is_empty) {
        return None;
    }
    let request_methods = match (&a.request_methods, &b.request_methods) {
        (Some(x), Some(y)) => {
            let v: Vec<String> = x.iter().filter(|m| y.contains(m)).cloned().collect();
            if v.is_empty() {
                return None;
            }
            Some(v)
        }
        (x, y) => x.clone().or_else(|| y.clone()),
    };
    let domain_type = match (a.domain_type, b.domain_type) {
        (Some(x), Some(y)) if x != y => return None,
        (x, y) => x.or(y),
    };
    Some(Condition {
        url_filter,
        regex_filter: None,
        is_url_filter_case_sensitive: case,
        initiator_domains: include(&a.initiator_domains, &b.initiator_domains)?,
        excluded_initiator_domains: exclude(&a.excluded_initiator_domains, &b.excluded_initiator_domains),
        request_domains: include(&a.request_domains, &b.request_domains)?,
        excluded_request_domains: exclude(&a.excluded_request_domains, &b.excluded_request_domains),
        resource_types,
        request_methods,
        excluded_request_methods: exclude(&a.excluded_request_methods, &b.excluded_request_methods),
        domain_type,
        ..Condition::default()
    })
}

#[cfg(test)]
mod tests {
    use super::*;

    fn s(v: &[&str]) -> Vec<String> {
        v.iter().map(|x| x.to_string()).collect()
    }

    #[test]
    fn hosts_in_common() {
        let b: BTreeSet<String> = s(&["ads.example", "x.cdn.example", "other.example"]).into_iter().collect();
        assert_eq!(overlap(s(&["a.ads.example", "cdn.example"]).iter(), &b), ["a.ads.example", "x.cdn.example"]);
        assert_eq!(overlap(s(&["none.example"]).iter(), &b), Vec::<String>::new());
        assert_eq!(anchored_host("||ads.example/x"), Some("ads.example"));
        assert_eq!(anchored_host("||ads.example"), None);
        assert_eq!(anchored_host("||ads.*/x"), None);
        assert!(under("a.b.example", "b.example") && !under("ab.example", "b.example"));
    }

    #[test]
    fn combining_conditions() {
        let c = |u: Option<&str>, d: Option<&[&str]>| Condition { url_filter: u.map(str::to_string), request_domains: d.map(s), ..Condition::default() };
        // The narrower of two patterns, when one contains the other.
        assert_eq!(both(&c(Some("||a.example/x/y"), None), &c(Some("||a.example/x"), None)).unwrap().url_filter.as_deref(), Some("||a.example/x/y"));
        assert_eq!(both(&c(Some("||a.example/x"), None), &c(Some("/y/"), None)), None);
        assert_eq!(both(&c(Some("||a.example/xy"), None), &c(Some("||a.example/x|"), None)), None);
        // A pattern and a host list go side by side.
        let m = both(&c(Some("/ad.js"), None), &c(None, Some(&["a.example"]))).unwrap();
        assert_eq!((m.url_filter.as_deref(), m.request_domains), (Some("/ad.js"), Some(s(&["a.example"]))));
        // First party and third party have nothing in common.
        let p = |t| Condition { domain_type: Some(t), ..Condition::default() };
        assert_eq!(both(&p(blockade_dnr::DomainType::FirstParty), &p(blockade_dnr::DomainType::ThirdParty)), None);
    }
}
