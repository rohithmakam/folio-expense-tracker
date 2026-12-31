# Folio

A personal finance ledger with monthly and annual reports. Open `index.html` in a modern browser, or serve that file on GitHub Pages. The site runs without a build service, analytics or external scripts.

## Use your workbook

Choose **Settings → Import file** and select the expense tracker workbook or a Folio JSON backup. Review the entry count before replacing the current ledger. Folio reads the Expenses, Income and Lists worksheets locally and uses the year and month selected on Summary. The month picker and chart also save the reporting month to the ledger. Connected devices use that selection when they sync. New transactions, list changes and reports live in Folio. Export a backup from Settings to keep a portable copy.

## Calculations

- Personal expenses exclude the family contribution category. Net savings equal income less UPI expenses and the previous month’s card bill. UPI expenses include family contributions paid by UPI.
- Savings rate divides net savings by total income. Savings rate after family uses income less family contributions. Each rate is zero when its denominator is zero or negative. Annual rates use annual totals.
- Total accumulated savings carry monthly net savings forward from the first recorded transaction through the selected month, including earlier years and months with losses.
- Blank payment methods default to UPI. Card purchases count toward spending on the purchase date. The next calendar month carries the full assumed card repayment, including January for the preceding December.
- Net cash remaining equals income less UPI expenses and assumed card repayment. For a full year, the next bill equals December card purchases.
- Reports use integer paise and present Indian rupees. Renaming the family category keeps its financial treatment.

## Use the same ledger on another device

To share the app with someone who wants their own records, use **Settings → Share Folio → Copy app link**. They open it in their own browser, create their own private repository on GitHub with a README, and connect it with a token restricted to that repository. They can then pair their own devices. A pairing link and its separate code grant access to an existing ledger.

Folio keeps a local copy on each device and shares updates through a separate private GitHub repository. Open **Settings → Connect this device** on the laptop and phone. The connection form links to GitHub's fine-grained token setup. Select only the private data repository and grant Contents read and write access. Use a separate token per device. Selecting **Remember on this personal device** saves the token in that browser between visits. Disconnect removes the browser's saved access. You can revoke a device token in GitHub settings.

An empty browser loads the existing private ledger. When two populated copies differ at first connection, you can combine entries or load the shared copy. Subsequent saves upload automatically. A visible page checks for updates about every ten seconds and when returning to the app. Sync pauses during open entry forms. Offline edits are saved on the device and retried after reconnection. Separate transaction changes merge using the last shared revision. Overlapping edits to the same item open a review in Settings, with both versions available for comparison.

On a connected device, **Settings → Pair another device** displays a QR code. Scan it with the phone camera, then choose **Show pairing code** on the connected device and enter the code on the phone. Folio accepts a pairing for ten minutes. The QR carries an encrypted copy of the repository credential, unlocked by the separate pairing code. Anyone with both can obtain that credential. Paired devices share the same token and its expiry. To revoke all devices paired with that token, revoke it on GitHub. You can also create a separate device token for independent revocation.

The private repository holds the ledger and its revision history. Restrict it to the intended readers. Folio stores the device copy and sync checkpoint in IndexedDB. Small ledgers use a single JSON file. As a ledger grows, Folio splits it into numbered files and commits the parts and their index together. Folio imposes no fixed total ledger size. Available browser storage, memory and GitHub repository and API limits still apply. Users of a fork can specify their own private repository in the connection form.

## Recover a ledger

**Synced** means Folio successfully checked or saved the shared revision. **Sync pending** and **Offline** mean changes can still be present only in that browser. Keep the browser data until sync finishes, or download a backup from Settings before clearing it.

If the public site is unavailable, sign in to your private GitHub repository and select **Code → Download ZIP**. To recover an earlier revision, browse the repository at the corresponding commit and download that ZIP. Open a saved copy of the standalone `index.html` and use **Settings → Import file** to restore the ZIP or an exported JSON backup. For independent recovery with standard tools, extract the ZIP. A `folio-ledger.json` containing an `entries` array holds the full ledger. For a segmented ledger, concatenate the bytes of the files in `folio-ledger-parts/` in ascending filename order to obtain the same UTF-8 ledger JSON. Review the count before confirming. Import into a disconnected browser profile to inspect a backup independently.

For a separate recovery copy, keep a dated JSON backup after large changes and periodically between them. Store it privately outside your browser and GitHub account. Each backup contains readable financial records. GitHub access tokens expire independently of the ledger. Update an expired token in Settings and reconnect any paired devices that used it.

## Development

Requires Node.js for rebuilding and tests. Run `node build.mjs` to regenerate the standalone page after changing files in `src/`. Run `node --test` to check reporting, merge behavior and pairing. Publish the main branch root with GitHub Pages. QR rendering uses the bundled MIT-licensed qrcode-generator 2.0.4.

