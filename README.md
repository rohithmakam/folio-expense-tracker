# Folio

A personal finance ledger with monthly and annual reports. Open `index.html` in a modern browser, or serve that file on GitHub Pages. The site runs without a build service, analytics or external scripts.

## Use your workbook

Choose **Settings → Import file** and select the expense tracker workbook or a Folio JSON backup. Review the entry count before replacing the current ledger. Folio reads the Expenses, Income and Lists worksheets locally. New transactions, list changes and reports live in Folio. Export a backup from Settings to keep a portable copy.

## Calculations

- Personal expenses exclude the family contribution category. Net savings equal income less family contributions and personal expenses.
- Savings rate divides net savings by income after family contributions and returns zero when the denominator is zero or negative.
- Blank payment methods default to UPI. Card purchases count toward spending on the purchase date. The next calendar month carries the full assumed card repayment, including January for the preceding December.
- Net cash remaining equals income less UPI expenses and assumed card repayment. For a full year, the next bill equals December card purchases.
- Reports use integer paise and present Indian rupees. Renaming the family category keeps its financial treatment.

## Use the same ledger on another device

Each browser starts with its own ledger. To sync, create a separate, initialized **private** GitHub repository for financial data. Create a fine-grained personal access token restricted to that repository with Contents read and write access. Open **Settings → Connect private ledger**. On the first device, import the workbook, connect and confirm the initial upload. On another device, connect to the same private repository and confirm the cloud copy. Refresh from cloud to read subsequent changes. While connected, each edit is saved locally and then committed to the private ledger. The token is kept in memory for the current page session.

The data repository contains the ledger and its revision history. Keep it private and restrict collaborators. A conflict or network error keeps the local edits and disconnects sync. Download a backup before reconnecting. The data file limit for this sync method is 950 KB. The public application repository contains only source code.

## Development

Requires Node.js for rebuilding and tests. Run `node build.mjs` to regenerate the standalone page after changing files in `src/`. Run `node --test model.test.mjs` to check reporting and validation. Publish the main branch root with GitHub Pages.

