//! Entities in network filters (`domain=example.*`): DESIGN.md section 5.
//!
//! uBlock Origin reads `example.*` as "example under any public suffix".
//! declarativeNetRequest matches whole domain names only, and the public
//! suffix list has thousands of entries, so an entity becomes the name under
//! each suffix below. A site under a suffix that is not in the list is missed:
//! the filter gets narrower, never broader.

/// The suffixes that the lists themselves use for names they also write as
/// entities: at least three such names in the lists of 2026-12-22 (84,450
/// names, 2,127 entities). Sorted.
pub const SUFFIXES: &[&str] = &[
    "ac", "ae", "al", "am", "app", "art", "asia", "at", "be", "beauty", "bg", "bio", "biz", "blog", "by", "bz", "ca", "cam", "cc", "center", "cfd",
    "ch", "cl", "click", "cloud", "club", "cn", "co", "co.cr", "co.id", "co.il", "co.in", "co.jp", "co.kr", "co.nz", "co.th", "co.uk", "co.za", "com",
    "com.ar", "com.au", "com.br", "com.co", "com.do", "com.ec", "com.hk", "com.mx", "com.my", "com.ni", "com.pa", "com.ph", "com.py", "com.sg",
    "com.sv", "com.tr", "com.ua", "com.uy", "cv", "cx", "cyou", "cz", "day", "de", "desi", "dev", "dk", "ec", "ee", "es", "eu", "fan", "fi", "fm",
    "fr", "fun", "fyi", "gg", "gr", "hk", "hr", "hu", "icu", "id", "ie", "im", "in", "info", "ink", "io", "is", "it", "jp", "kr", "kz", "la", "lat",
    "li", "life", "link", "live", "lol", "lt", "lu", "lv", "me", "media", "mom", "monster", "mov", "mx", "my", "name", "net", "nl", "no", "nu", "nz",
    "one", "online", "org", "pe", "ph", "pink", "pk", "pl", "plus", "pm", "pro", "ps", "pt", "pw", "re", "rip", "ro", "rs", "ru", "run", "sbs", "se",
    "sg", "sh", "shop", "si", "site", "sk", "sn", "so", "space", "st", "store", "studio", "su", "sx", "tf", "to", "today", "top", "tr", "tube", "tv",
    "tw", "ua", "uk", "uno", "us", "video", "vip", "vn", "watch", "website", "win", "world", "ws", "xxx", "xyz",
];

/// `example` (from `example.*`) under every suffix.
pub fn expand(base: &str) -> impl Iterator<Item = String> + '_ {
    SUFFIXES.iter().map(move |s| format!("{base}.{s}"))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn suffixes_are_sorted_and_unique() {
        assert!(SUFFIXES.windows(2).all(|w| w[0] < w[1]));
        assert!(expand("example").any(|d| d == "example.co.uk"));
    }
}
