// Goes to the web address in the fragment. A sandboxed page (manifest.json,
// "sandbox"): it has no extension APIs and no origin.

const target = location.hash.slice(1);
if (/^https?:\/\//i.test(target)) location.replace(target);
