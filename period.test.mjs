import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import vm from "node:vm";

const { newBook, checkBook, mergeBooks } = vm.runInNewContext(
  ["model", "merge"]
    .map((name) =>
      fs.readFileSync(
        new URL("./src/" + name + ".js", import.meta.url),
        "utf8",
      ),
    )
    .join("\n") + ";({newBook, checkBook, mergeBooks})",
);
test("A legacy device merges an offline entry with a newly selected reporting month", () => {
  const base = newBook();
  const phone = structuredClone(base);
  phone.entries.push({
    id: "offline",
    type: "expense",
    date: "2025-12-06",
    group: "Food",
    note: "Lunch",
    cents: 425,
    method: "UPI",
  });
  const laptop = { ...base, version: 2, reportPeriod: "2026-02" };
  const result = mergeBooks(base, phone, laptop);
  assert.equal(result.conflicts.length, 0);
  assert.equal(result.book.version, 2);
  assert.equal(result.book.reportPeriod, "2026-02");
  assert.equal(result.book.entries[0].id, "offline");
  assert.doesNotThrow(() => checkBook(newBook()));
  assert.throws(() => checkBook({ ...laptop, reportPeriod: "2026-13" }));
});
test("Concurrent month changes use the existing conflict review", () => {
  const base = { ...newBook(), version: 2, reportPeriod: "2026-01" };
  const local = { ...base, reportPeriod: "2026-02" },
    cloud = { ...base, reportPeriod: "2026-03" };
  assert.equal(
    mergeBooks(base, local, cloud).conflicts[0].label,
    "Reporting month",
  );
  assert.equal(
    mergeBooks(base, local, cloud, "local").book.reportPeriod,
    "2026-02",
  );
  assert.equal(
    mergeBooks(base, local, cloud, "cloud").book.reportPeriod,
    "2026-03",
  );
});
