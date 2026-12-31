import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import vm from "node:vm";
const src = readFileSync(new URL("./src/model.js", import.meta.url), "utf8");
const { newBook, checkBook, yearReport } = vm.runInNewContext(
  src + ";({newBook,checkBook,yearReport})",
);
function sample() {
  const b = newBook();
  function add(type, date, group, cents, method = "UPI") {
    b.entries.push({
      id: String(b.entries.length),
      type,
      date,
      group,
      cents,
      method,
      note: "",
    });
  }
  add("expense", "2025-12-18", "Travel", 20000, "Credit Card");
  add("income", "2026-01-01", "Salary", 100000);
  add("expense", "2026-01-02", b.family, 15000);
  add("expense", "2026-01-03", "Food", 10000);
  add("expense", "2026-01-14", "Shopping", 5000, "Credit Card");
  add("expense", "2026-12-28", b.family, 4000, "Credit Card");
  return b;
}
test("Purchase month, family exclusion and January cash carryover", () => {
  const b = checkBook(sample()),
    r = yearReport(b, 2026),
    jan = r.months[0];
  assert.equal(jan.personal, 15000);
  assert.equal(jan.family, 15000);
  assert.equal(jan.upi, 25000);
  assert.equal(jan.due, 5000);
  assert.equal(jan.repayment, 20000);
  assert.equal(jan.cash, 55000);
  assert.equal(jan.savings, 70000);
  assert.equal(jan.rate, 70000 / 85000);
  assert.equal(r.months[1].repayment, 5000);
  assert.equal(r.annual.due, 4000);
  assert.equal(r.annual.repayment, 25000);
  assert.equal(r.annual.cash, 50000);
  assert.equal(r.annual.savings, 66000);
  assert.equal(r.annual.rate, 66000 / 81000);
  assert.equal(r.months[11].rate, 0);
});
test("Rejects a duplicated row and an invalid calendar date", () => {
  const b = sample();
  b.entries.push(b.entries[0]);
  assert.throws(() => checkBook(b));
  b.entries.pop();
  b.entries[0].date = "2026-02-31";
  assert.throws(() => checkBook(b));
});
test("Zero income and empty ledger", () => {
  const r = yearReport(newBook(), 2026);
  assert.equal(r.annual.rate, 0);
  assert.equal(r.months.length, 12);
  assert.equal(r.annual.cash, 0);
});
