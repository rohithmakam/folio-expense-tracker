import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import vm from "node:vm";

const source = ["model", "merge"]
  .map((name) =>
    fs.readFileSync(new URL("./src/" + name + ".js", import.meta.url), "utf8"),
  )
  .join("\n");
const { newBook, mergeBooks } = vm.runInNewContext(
  source + ";({newBook,mergeBooks})",
);
const entry = (id, cents = 100) => ({
  id,
  type: "expense",
  date: "2026-12-20",
  cents,
  group: "Food",
  note: "Lunch",
  method: "UPI",
});
function ledger(...entries) {
  return { ...newBook(), entries };
}
test("Independent laptop and phone additions converge without duplicates", () => {
  const base = ledger(),
    local = ledger(entry("laptop")),
    remote = ledger(entry("phone"));
  const result = mergeBooks(base, local, remote);
  assert.equal(result.conflicts.length, 0);
  assert.deepEqual(
    Array.from(result.book.entries, (r) => r.id),
    ["phone", "laptop"],
  );
  const retry = mergeBooks(base, local, result.book);
  assert.equal(retry.conflicts.length, 0);
  assert.equal(retry.book.entries.length, 2);
});
test("A deletion and an unrelated edit both survive", () => {
  const base = ledger(entry("a"), entry("b")),
    local = ledger(entry("b")),
    remote = ledger(entry("a"), entry("b", 200));
  const result = mergeBooks(base, local, remote);
  assert.equal(result.conflicts.length, 0);
  assert.equal(result.book.entries.length, 1);
  assert.equal(result.book.entries[0].cents, 200);
});
test("Overlapping edit/delete requires a choice and preserves independent additions", () => {
  const base = ledger(entry("a")),
    local = ledger(entry("b")),
    remote = ledger(entry("a", 200), entry("c"));
  assert.equal(mergeBooks(base, local, remote).conflicts.length, 1);
  assert.deepEqual(
    Array.from(
      mergeBooks(base, local, remote, "local").book.entries,
      (r) => r.id,
    ),
    ["c", "b"],
  );
  assert.deepEqual(
    Array.from(
      mergeBooks(base, local, remote, "cloud").book.entries,
      (r) => r.id,
    ),
    ["a", "c", "b"],
  );
});
test("Renaming the family group retains a concurrent family contribution", () => {
  const base = ledger(),
    local = ledger({ ...entry("a"), group: base.family }),
    remote = ledger();
  remote.categories[1] = remote.family = "Family support";
  const result = mergeBooks(base, local, remote);
  assert.equal(result.conflicts.length, 0);
  assert.equal(result.book.entries[0].group, "Family support");
});
import { webcrypto } from "node:crypto";
test("Device pairing accepts the matching code, rejects an incorrect code and checks expiry", async () => {
  let now = Date.now();
  const api = vm.runInNewContext(
    fs.readFileSync(new URL("./src/pair.js", import.meta.url), "utf8") +
      ";({makePairing,openPairing})",
    {
      crypto: webcrypto,
      TextEncoder,
      TextDecoder,
      Uint8Array,
      btoa,
      atob,
      Date: { now: () => now },
    },
  );
  const access = {
    repo: "test/private-ledger",
    token: "github_pat_test_fixture",
  };
  const pair = await api.makePairing(access);
  assert.equal(pair.code.replaceAll("-", "").length, 12);
  assert.equal(pair.packet.includes(access.token), false);
  const unlocked = await api.openPairing(pair.packet, pair.code.toLowerCase());
  assert.equal(unlocked.repo, access.repo);
  assert.equal(unlocked.token, access.token);
  const otherCode = (pair.code[0] === "A" ? "B" : "A") + pair.code.slice(1);
  await assert.rejects(
    api.openPairing(pair.packet, otherCode),
    /did not match/,
  );
  now += 11 * 60000;
  await assert.rejects(api.openPairing(pair.packet, pair.code), /expired/);
});
