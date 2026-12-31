const MONTHS = [
  "Jan",
  "Feb",
  "Mar",
  "Apr",
  "May",
  "Jun",
  "Jul",
  "Aug",
  "Sep",
  "Oct",
  "Nov",
  "Dec",
];
const EXPENSES = [
  "Food",
  "Family Contribution",
  "Home Groceries",
  "Bills & Utilities",
  "Investments",
  "Shopping",
  "Health",
  "Entertainment",
  "Education",
  "Travel",
  "Personal Care",
  "Other",
  "Tea and Coffee",
];
const SOURCES = [
  "Salary",
  "Freelance / Side income",
  "Interest / Dividends",
  "Gift",
  "Refund",
  "Other income",
];
function newBook() {
  return {
    version: 1,
    categories: [...EXPENSES],
    sources: [...SOURCES],
    family: EXPENSES[1],
    entries: [],
  };
}
function validReportPeriod(value) {
  return (
    typeof value === "string" && /^(?!0000)\d{4}-(0[1-9]|1[0-2])$/.test(value)
  );
}
function checkBook(book) {
  const fail = () => {
    throw Error("Invalid ledger file. Your current entries are safe.");
  };
  if (!book || ![1, 2].includes(book.version) || !Array.isArray(book.entries))
    fail();
  if (book.version === 2 && !validReportPeriod(book.reportPeriod)) fail();
  for (const list of [book.categories, book.sources]) {
    if (
      !Array.isArray(list) ||
      !list.length ||
      new Set(list).size !== list.length ||
      list.some((v) => typeof v !== "string" || !v.trim())
    )
      fail();
  }
  if (!book.categories.includes(book.family)) fail();
  const ids = new Set();
  for (const r of book.entries) {
    if (
      !r ||
      typeof r.id !== "string" ||
      !r.id ||
      ids.has(r.id) ||
      !["income", "expense"].includes(r.type) ||
      !/^\d{4}-\d\d-\d\d$/.test(r.date) ||
      !Number.isFinite(Date.parse(r.date)) ||
      new Date(r.date).toISOString().slice(0, 10) !== r.date ||
      !Number.isSafeInteger(r.cents) ||
      typeof r.note !== "string" ||
      !(r.type === "income" ? book.sources : book.categories).includes(
        r.group,
      ) ||
      (r.type === "expense" && !["UPI", "Credit Card"].includes(r.method))
    )
      fail();
    ids.add(r.id);
  }
  return book;
}
function yearReport(book, year) {
  const empty = () => ({
    income: 0,
    personal: 0,
    family: 0,
    upi: 0,
    card: 0,
    repayment: 0,
    savings: 0,
    cash: 0,
    due: 0,
    rate: 0,
  });
  const months = MONTHS.map(empty);
  let previousCardBill = 0;
  let priorYearsNet = 0;
  for (const row of book.entries) {
    const y = Number(row.date.slice(0, 4)),
      m = Number(row.date.slice(5, 7)) - 1;
    if (y < year) {
      priorYearsNet += row.type === "income" ? row.cents : -row.cents;
      if (
        y === year - 1 &&
        m === 11 &&
        row.type === "expense" &&
        row.method === "Credit Card"
      )
        previousCardBill += row.cents;
    }
    if (y !== year) continue;
    const s = months[m];
    if (row.type === "income") s.income += row.cents;
    else {
      s[row.group === book.family ? "family" : "personal"] += row.cents;
      s[row.method === "Credit Card" ? "card" : "upi"] += row.cents;
    }
  }
  const annual = empty();
  function calculateSavings(s) {
    s.savings = s.cash;
    s.rate = s.income > 0 ? s.savings / s.income : 0;
    const afterFamily = s.income - s.family;
    s.rateAfterFamily = afterFamily > 0 ? s.savings / afterFamily : 0;
  }
  // December's card purchases are still unpaid in the opening January balance.
  let balance = priorYearsNet + previousCardBill;
  for (const s of months) {
    s.repayment = previousCardBill;
    previousCardBill = s.card;
    s.due = s.card;
    s.cash = s.income - s.upi - s.repayment;
    calculateSavings(s);
    balance += s.savings;
    s.accumulatedSavings = balance;
    for (const key of [
      "income",
      "personal",
      "family",
      "upi",
      "card",
      "repayment",
      "cash",
    ])
      annual[key] += s[key];
  }
  annual.due = months[11].card;
  calculateSavings(annual);
  return { months, annual };
}
function grouped(rows, names) {
  const sums = new Map(names.map((n) => [n, 0]));
  for (const r of rows) sums.set(r.group, (sums.get(r.group) || 0) + r.cents);
  return [...sums].sort((a, b) => b[1] - a[1]);
}
