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
  assert.equal(jan.savings, 55000);
  assert.equal(jan.rate, 55000 / 100000);
  assert.equal(jan.rateAfterFamily, 55000 / 85000);
  assert.equal(jan.accumulatedSavings, 55000);
  assert.equal(r.months[1].repayment, 5000);
  assert.equal(r.annual.due, 4000);
  assert.equal(r.annual.repayment, 25000);
  assert.equal(r.annual.cash, 50000);
  assert.equal(r.annual.savings, 50000);
  assert.equal(r.annual.rate, 50000 / 100000);
  assert.equal(r.annual.rateAfterFamily, 50000 / 81000);
  assert.equal(r.months[11].rate, 0);
});
test("Accumulated savings carry across empty years and charge each card bill once", () => {
  const book = sample();
  book.entries.push({
    id: "opening",
    type: "income",
    date: "2022-01-01",
    group: "Salary",
    note: "",
    cents: 12300,
  });
  book.entries.reverse();
  assert.equal(yearReport(book, 2024).months[11].accumulatedSavings, 12300);
  assert.equal(yearReport(book, 2025).months[11].accumulatedSavings, 12300);
  const current = yearReport(book, 2026);
  assert.equal(current.months[0].accumulatedSavings, 67300);
  assert.equal(current.months[1].savings, -5000);
  assert.equal(current.months[1].accumulatedSavings, 62300);
  assert.equal(current.months[11].accumulatedSavings, 62300);
  const next = yearReport(book, 2027);
  assert.equal(next.months[0].savings, -4000);
  assert.equal(next.months[0].rate, 0);
  assert.equal(next.months[0].accumulatedSavings, 58300);
  assert.equal(yearReport(book, 2029).months[11].accumulatedSavings, 58300);
});
test("The two savings rates use independent denominators even in a loss month", () => {
  const book = sample();
  book.entries.find((row) => row.type === "income").cents = 10000;
  const jan = yearReport(book, 2026).months[0];
  assert.equal(jan.savings, -35000);
  assert.equal(jan.rate, -3.5);
  assert.equal(jan.rateAfterFamily, 0);
  assert.equal(jan.accumulatedSavings, -35000);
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
  assert.equal(r.annual.rateAfterFamily, 0);
  assert.equal(r.months[11].accumulatedSavings, 0);
  assert.equal(r.months.length, 12);
  assert.equal(r.annual.cash, 0);
});
