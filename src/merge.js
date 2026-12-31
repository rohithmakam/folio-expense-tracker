// A saved copy of the last shared revision distinguishes offline edits from deletions.
function sameValue(a, b) {
  if (a === b) return true;
  if (!a || !b || typeof a !== "object" || typeof b !== "object") return false;
  const keys = Object.keys(a);
  return (
    keys.length === Object.keys(b).length &&
    keys.every((k) => Object.hasOwn(b, k) && sameValue(a[k], b[k]))
  );
}

function mergeBooks(base, local, cloud, preference) {
  const conflicts = [];
  function choose(before, here, there, label) {
    if (sameValue(here, there) || sameValue(there, before)) return here;
    if (sameValue(here, before)) return there;
    conflicts.push({ label, here, there });
    return preference === "cloud" ? there : here;
  }

  function mergeList(key) {
    const [before, here, there] = [base, local, cloud].map((b) => b[key]);
    if (before.every((name) => here.includes(name) && there.includes(name)))
      return [...new Set([...there, ...here])];
    return [
      ...choose(
        before,
        here,
        there,
        key === "sources" ? "Income sources" : "Expense categories",
      ),
    ];
  }

  const out = {
    version: 1,
    categories: mergeList("categories"),
    sources: mergeList("sources"),
    family: choose(
      base.family,
      local.family,
      cloud.family,
      "Family contribution category",
    ),
    entries: [],
  };
  const period = choose(
    base.reportPeriod,
    local.reportPeriod,
    cloud.reportPeriod,
    "Reporting month",
  );
  if (period !== undefined) {
    out.version = 2;
    out.reportPeriod = period;
  }
  const [original, mine, theirs] = [base, local, cloud].map(
    (b) => new Map(b.entries.map((r) => [r.id, r])),
  );
  // Prefer the cloud's order so reconnecting clients converge to the same snapshot.
  for (const id of new Set([
    ...theirs.keys(),
    ...mine.keys(),
    ...original.keys(),
  ])) {
    const before = original.get(id),
      here = mine.get(id),
      there = theirs.get(id);
    const example = here || there || before;
    const row = choose(
      before,
      here,
      there,
      example.date + " · " + (example.note || example.group),
    );
    if (!row) continue;
    const entry = { ...row };
    if (entry.type === "expense" && entry.group === base.family)
      entry.group = out.family;
    const list = entry.type === "income" ? out.sources : out.categories;
    if (!list.includes(entry.group)) list.push(entry.group);
    out.entries.push(entry);
  }
  if (!out.categories.includes(out.family)) out.categories.push(out.family);
  return { book: checkBook(out), conflicts };
}
