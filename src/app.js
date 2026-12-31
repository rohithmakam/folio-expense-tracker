(async function application() {
  const $ = (s) => document.querySelector(s);
  const esc = (s) =>
    String(s).replace(
      /[&<>"']/g,
      (c) =>
        ({
          "&": "&amp;",
          "<": "&lt;",
          ">": "&gt;",
          '"': "&quot;",
          "'": "&#39;",
        })[c],
    );
  const money = (n) =>
    new Intl.NumberFormat("en-IN", {
      style: "currency",
      currency: "INR",
      minimumFractionDigits: n % 100 ? 2 : 0,
      maximumFractionDigits: 2,
    }).format(n / 100);
  const pct = (n) => (n * 100).toFixed(1) + "%";
  const today = new Date();
  const isoToday = [
    today.getFullYear(),
    String(today.getMonth() + 1).padStart(2, "0"),
    String(today.getDate()).padStart(2, "0"),
  ].join("-");
  const key = "folio.ledger.v1",
    baseKey = "folio.sync.checkpoint.v2";
  const noticeKey = "folio.device.revision";
  let book,
    db,
    base = null,
    saved = null,
    recoveryText = null;
  let damaged = false,
    busy = false,
    dialogBase = null;
  function validBase(state) {
    try {
      if (state && checkBook(state.book)) return state;
    } catch {}
    return null;
  }
  try {
    db = await openFolioDatabase();
    let migrated = false,
      oldBase,
      oldLedger;
    const state = await readDeviceLedger(db, () => {
      recoveryText = oldLedger = localStorage.getItem(key);
      oldBase = localStorage.getItem(baseKey);
      let prior = null;
      try {
        prior = validBase(JSON.parse(oldBase));
      } catch {}
      const initial =
        recoveryText === null
          ? window.FOLIO_INITIAL || newBook()
          : JSON.parse(recoveryText);
      migrated = true;
      return { book: checkBook(initial), base: prior };
    });
    recoveryText = JSON.stringify(state.book);
    book = checkBook(state.book);
    saved = state.revision;
    base = validBase(state.base);
    if (migrated && localStorage.getItem(baseKey) === oldBase)
      localStorage.removeItem(baseKey);
    if (
      migrated &&
      oldLedger !== null &&
      localStorage.getItem(key) === oldLedger
    )
      localStorage.removeItem(key);
    recoveryText = null;
  } catch {
    try {
      recoveryText ??= localStorage.getItem(key);
    } catch {}
    book = newBook();
    damaged = true;
  }
  let period = book.reportPeriod || window.FOLIO_PERIOD || isoToday.slice(0, 7);
  let page,
    typeFilter = "all",
    search = "",
    methodFilter = "",
    scope = "month",
    pageLimit = 100;
  $("#period").value = period;
  function tell(message) {
    const t = $("#toast");
    t.textContent = message;
    t.hidden = false;
    clearTimeout(t.timer);
    t.timer = setTimeout(() => (t.hidden = true), 6500);
  }
  function heading(name, body) {
    return `<div class="dialoghead"><h2 id="dialog-title">${name}</h2><button class="x" type="button" data-close aria-label="Close">×</button></div>${body}<p class="error" id="dialogerror" role="alert"></p>`;
  }
  function modal(name, body) {
    dialogBase = saved;
    $("#modal").innerHTML = heading(name, body);
    if (!$("#dialog").open) $("#dialog").showModal();
  }
  function options(items, selected) {
    return items
      .map(
        (v) =>
          `<option ${v === selected ? "selected" : ""} value="${esc(v)}">${esc(v)}</option>`,
      )
      .join("");
  }
  function cardhead(name, sub = "", extra = "") {
    return `<div class="cardhead"><div><h2>${name}</h2>${sub ? `<p class="sub">${sub}</p>` : ""}</div>${extra}</div>`;
  }
  function blanks(note) {
    return `<p class="empty">${note}</p>`;
  }
  function titleMonth() {
    return new Date(period + "-15T12:00:00").toLocaleDateString("en-IN", {
      month: "long",
      year: "numeric",
    });
  }
  function currentRows(unit = "month") {
    return book.entries
      .filter((r) =>
        r.date.startsWith(
          unit === "month" ? period : unit === "year" ? period.slice(0, 4) : "",
        ),
      )
      .sort((a, b) => b.date.localeCompare(a.date) || b.id.localeCompare(a.id));
  }
  const metrics = [
    ["income", "Total income"],
    ["personal", "Personal expenses"],
    ["family", "Given to family"],
    ["savings", "Net savings after card repayment"],
    ["rate", "Savings rate", pct],
    ["rateAfterFamily", "Savings rate after family", pct],
    ["upi", "UPI expenses"],
    ["card", "Credit card spending"],
    ["repayment", "Assumed card repayment"],
    ["cash", "Net cash remaining"],
    ["due", "Card bill due next month"],
  ];
  function rowsTable(rows) {
    if (!rows.length) return blanks("No entries in this view.");
    return (
      `<div class="scroll"><table><thead><tr><th>Date</th><th>Entry</th><th>Method</th><th class="num">Amount</th><th><span class="sr">Actions</span></th></tr></thead><tbody>` +
      rows
        .map(
          (r) =>
            `<tr><td>${esc(new Date(r.date + "T12:00:00").toLocaleDateString("en-GB", { day: "2-digit", month: "short", year: "2-digit" }))}</td><td class="entrydesc"><b>${esc(r.note || r.group)}</b><small>${esc(r.group)}</small></td><td><span class="pill">${esc(r.type === "income" ? "Income" : r.method)}</span></td><td class="num money ${r.type === "income" ? "positive" : ""}">${r.type === "income" ? "+" : "−"}${money(r.cents)}</td><td class="num"><button class="textbtn" data-edit="${esc(r.id)}" aria-label="Edit ${esc(r.note || r.group)}">Edit</button></td></tr>`,
        )
        .join("") +
      "</tbody></table></div>"
    );
  }
  function icon(name) {
    return `<svg class="icon" aria-hidden="true" focusable="false"><use href="#ic-${name}"/></svg>`;
  }
  function stat(title, num, detail, symbol, featured = false) {
    return `<article class="${featured ? "card stat hero" : "stat"}"><span class="eyebrow"><span class="symbol" aria-hidden="true">${icon(symbol)}</span>${title}</span><strong>${money(num)}</strong><small>${detail}</small></article>`;
  }
  function barChart(months) {
    const max = Math.max(1, ...months.flatMap((s) => [s.income, s.personal]));
    return (
      `<div class="chart" aria-label="Monthly income and personal expenses">` +
      months
        .map(
          (s, i) =>
            `<button class="monthcol ${i + 1 === +period.slice(5) ? "chosen" : ""}" data-month="${i + 1}" title="${MONTHS[i]} · Income ${money(s.income)} · Personal expenses ${money(s.personal)}" aria-label="View ${MONTHS[i]}, income ${money(s.income)}, personal expenses ${money(s.personal)}"><span class="bar income-bar" style="height:${(Math.max(0, s.income) / max) * 96}%"></span><span class="bar expense-bar" style="height:${(Math.max(0, s.personal) / max) * 96}%"></span></button>`,
        )
        .join("") +
      `</div><div class="axis">${MONTHS.map((m) => `<span>${m}</span>`).join("")}</div><div class="legend"><span><i class="sw income-bar"></i>Income</span><span><i class="sw expense-bar"></i>Personal expenses</span></div>`
    );
  }
  const accessKey = "folio.sync.device.v2";
  let syncLabel = "On this device",
    syncDetail = "",
    conflict = null,
    running = false,
    retryAt = 0,
    failures = 0;
  function checkpoint() {
    return base;
  }
  function loadAccess() {
    const raw =
      sessionStorage.getItem(accessKey) || localStorage.getItem(accessKey);
    const access = raw ? JSON.parse(raw) : null;
    return access &&
      /^[a-z\d-]+\/[a-z\d_.-]+$/i.test(access.repo) &&
      typeof access.token === "string"
      ? access
      : null;
  }
  function paintStatus() {
    const status = $("#status");
    const label = connection ? syncLabel : "On this device";
    status.textContent = label;
    status.dataset.state = label;
  }
  function setSync(label, detail = "") {
    syncLabel = label;
    syncDetail = detail;
    paintStatus();
    const message = $("#sync-message");
    if (message) message.textContent = detail;
    const review = $("#review-sync");
    if (review) review.hidden = !conflict;
  }
  function forgetAccess() {
    sessionStorage.removeItem(accessKey);
    localStorage.removeItem(accessKey);
    connection = null;
    conflict = null;
    retryAt = 0;
    failures = 0;
    setSync("On this device");
  }
  function join(session, remember) {
    const access = { repo: session.repo, token: session.token };
    const store = remember ? localStorage : sessionStorage,
      other = remember ? sessionStorage : localStorage;
    other.removeItem(accessKey);
    store.setItem(accessKey, JSON.stringify(access));
    connection = access;
    conflict = null;
    failures = 0;
    retryAt = 0;
  }
  async function persist(updates) {
    if (damaged)
      throw Error(
        "Browser storage is unavailable. Recover your ledger before saving changes.",
      );
    const next = await writeDeviceLedger(db, saved, updates);
    saved = next;
    if ("book" in updates) installBook(updates.book);
    if ("base" in updates) base = updates.base;
    try {
      localStorage.setItem(noticeKey, next);
    } catch {}
  }
  function describeVersion(row) {
    if (row == null) return "Deleted";
    if (Array.isArray(row)) return row.join(", ");
    if (typeof row !== "object") return String(row);
    return [
      row.date,
      row.type,
      money(row.cents),
      row.group,
      row.note,
      row.method,
    ]
      .filter(Boolean)
      .join(" · ");
  }
  function reviewConflict() {
    const review = conflict;
    if (!review) return;
    const list = review.items
      .map(
        (c) =>
          `<div class="detail"><div><b>${esc(c.label)}</b><small>This device · ${esc(describeVersion(c.here))}</small><small>Private ledger · ${esc(describeVersion(c.there))}</small></div></div>`,
      )
      .join("");
    modal(
      "Review overlapping edits",
      `<p class="muted">Choose which versions to keep for the items below. Other entries from both devices will be combined.</p>${list}<div class="end"><button id="use-cloud">Use private ledger versions</button><button class="primary" id="use-local">Use this device’s versions</button></div>`,
    );
    for (const side of ["cloud", "local"])
      $("#use-" + side).onclick = () => {
        $("#dialog").close();
        void synchronize(true, { review, side });
      };
  }
  async function exchange(resolution) {
    const active = connection,
      before = saved;
    if (!active || $("#dialog").open) return;
    const base = checkpoint();
    if (!base || base.repo !== active.repo)
      throw Error("Reconnect to choose the private ledger for this browser.");
    const cursor = { ...active },
      remote = await readShared(cursor);
    if (!remote) throw Error("The shared ledger file is missing.");
    const current = () => connection === active && before === saved;
    if (!current() || $("#dialog").open) return;
    const choice =
      resolution &&
      resolution.review.sha === cursor.sha &&
      resolution.review.local === saved
        ? resolution.side
        : undefined;
    const clean =
      base.sha === cursor.sha &&
      (active.verifiedRevision === before ||
        (sameValue(base.book, book) && sameValue(book, remote)));
    const result = clean
      ? { book, conflicts: [] }
      : mergeBooks(base.book, book, remote, choice);
    if (result.conflicts.length && !choice) {
      conflict = { sha: cursor.sha, local: saved, items: result.conflicts };
      setSync(
        "Review sync conflict",
        "Open the conflict review to choose between overlapping edits.",
      );
      return;
    }
    conflict = null;
    if (!clean && !sameValue(result.book, remote)) {
      busy = true;
      setSync("Uploading…", "Sending changes to your private ledger.");
      await pushBook(cursor, result.book);
    }
    if (!current()) return;
    const changed = !sameValue(book, result.book);
    if (changed || base.sha !== cursor.sha || !clean) {
      const updates = {
        base: { repo: cursor.repo, sha: cursor.sha, book: result.book },
      };
      if (changed) updates.book = result.book;
      await persist(updates);
    }
    active.cache = cursor.cache;
    active.verifiedRevision = saved;
    failures = 0;
    retryAt = 0;
    busy = false;
    if (changed) render();
    setSync(
      "Synced",
      "Changes sync automatically while Folio is open. Last checked " +
        new Date().toLocaleTimeString([], {
          hour: "2-digit",
          minute: "2-digit",
        }) +
        ".",
    );
  }
  async function synchronize(force = false, resolution = null) {
    if (
      !connection ||
      running ||
      damaged ||
      $("#dialog").open ||
      (!force && (document.hidden || Date.now() < retryAt || conflict))
    )
      return;
    if (navigator.onLine === false) {
      setSync(
        "Offline",
        "Edits are saved on this device and will sync when the network returns.",
      );
      return;
    }
    running = true;
    const active = connection;
    try {
      const run = async () => {
        for (let attempt = 0; attempt < 3; attempt++) {
          try {
            await exchange(resolution);
            return;
          } catch (e) {
            if (![409, 422].includes(e.status) || attempt === 2) throw e;
            busy = false;
          }
        }
      };
      if (navigator.locks)
        await navigator.locks.request(
          "folio-private-ledger-sync",
          { ifAvailable: true },
          (lock) => (lock ? run() : undefined),
        );
      else await run();
    } catch (e) {
      if (connection === active) {
        retryAt =
          Date.now() + Math.min(60000, 5000 * 2 ** Math.min(++failures, 4));
        const denied = [401, 403, 404].includes(e.status);
        setSync(
          denied ? "Check access" : "Sync pending",
          e.message +
            " Local edits are saved. " +
            (denied
              ? "Update access if your token expired."
              : "Folio will retry automatically."),
        );
      }
    } finally {
      running = false;
      busy = false;
    }
  }
  function overview() {
    const year = +period.slice(0, 4),
      { months } = yearReport(book, year),
      s = months[+period.slice(5) - 1],
      rows = currentRows();
    const personalRows = rows.filter(
      (r) => r.type === "expense" && r.group !== book.family,
    );
    const paid = { UPI: 0, "Credit Card": 0 };
    for (const row of personalRows) paid[row.method] += row.cents;
    const paymentDetail = `UPI ${money(paid.UPI)} · Credit card ${money(paid["Credit Card"])}<br>Excludes family contributions`;
    const groups = grouped(
      personalRows,
      book.categories.filter((c) => c !== book.family),
    )
      .filter(([, n]) => n !== 0)
      .slice(0, 4);
    const breakdown = groups
      .map(
        ([name, n]) =>
          `<div class="breakrow"><div class="row"><span>${esc(name)}</span><b>${money(n)}</b></div><div class="track"><i style="width:${Math.min(100, Math.abs(n / (s.personal || 1)) * 100)}%"></i></div></div>`,
      )
      .join("");
    return `<div class="stats">${stat("Net savings", s.savings, pct(s.rate) + " of total income", "savings", true)}<div class="card summary-glass">${stat("Total accumulated savings", s.accumulatedSavings, "Through " + titleMonth(), "balance")}${stat("Total income", s.income, titleMonth(), "income")}${stat("Personal expenses", s.personal, paymentDetail, "spend")}</div></div>
 <div class="grid2"><article class="card">${cardhead("Income & spending", "Your year, month by month.", `<span class="chip">${year}</span>`)}${barChart(months)}</article><article class="card">${cardhead("Spending breakdown", "Top personal expense categories.")} ${breakdown || `<div class="break-empty">${icon("spend")}<span>No personal expenses in ${titleMonth()}.</span></div>`}</article></div>
 <div class="activity-grid"><article class="card">${cardhead("Recent entries", titleMonth(), '<a class="btn" href="#ledger">View ledger →</a>')}${rowsTable(rows.slice(0, 5))}${book.entries.length ? "" : "<button data-import>Import workbook</button>"}</article>
 <article class="card">${cardhead("Cash flow", "Card purchases are repaid the following month.")}<div class="detail"><span>Net cash remaining</span><b>${money(s.cash)}</b></div><div class="detail"><span>Assumed card repayment</span><b>${money(s.repayment)}</b></div><div class="detail"><span>Card bill due next month</span><b>${money(s.due)}</b></div></article></div>`;
  }
  function results() {
    const rows = currentRows(scope).filter(
      (r) =>
        (typeFilter === "all" || r.type === typeFilter) &&
        (!methodFilter || r.method === methodFilter) &&
        [r.date, r.note, r.group, r.method]
          .join(" ")
          .toLowerCase()
          .includes(search.toLowerCase()),
    );
    return `<p class="muted">${rows.length} ${rows.length === 1 ? "entry" : "entries"}</p>${rowsTable(rows.slice(0, pageLimit))}${rows.length > pageLimit ? '<button id="more">Show more entries</button>' : ""}`;
  }
  function ledger() {
    return `<article class="card">${cardhead("Transactions", "Record income, UPI payments and credit card purchases.")}<div class="tabs">${["all", "expense", "income"].map((t, i) => `<button data-type="${t}" aria-pressed="${typeFilter === t}">${["All entries", "Expenses", "Income"][i]}</button>`).join("")}</div><div class="toolbar"><input id="search" type="search" value="${esc(search)}" placeholder="Search notes or categories" aria-label="Search entries"><select id="scope" aria-label="Date range">${[
      ["month", "Selected month"],
      ["year", "Selected year"],
      ["all", "All dates"],
    ]
      .map(
        ([v, l]) =>
          `<option value="${v}" ${v === scope ? "selected" : ""}>${l}</option>`,
      )
      .join(
        "",
      )}</select><select id="methodfilter" aria-label="Filter payment method"><option value="">All methods</option>${options(["UPI", "Credit Card"], methodFilter)}</select></div><div id="results">${results()}</div></article>`;
  }
  function reports() {
    const y = +period.slice(0, 4),
      { months, annual } = yearReport(book, y),
      s = months[+period.slice(5) - 1];
    function reportGroups(type, names) {
      const clean = (rows) =>
        rows.filter(
          (r) =>
            r.type === type && (type !== "expense" || r.group !== book.family),
        );
      const mo = new Map(grouped(clean(currentRows()), names)),
        yr = new Map(grouped(clean(currentRows("year")), names));
      const totalM = [...mo.values()].reduce((a, b) => a + b, 0),
        totalY = [...yr.values()].reduce((a, b) => a + b, 0);
      return (
        `<article class="card widecard">${cardhead(type === "income" ? "Income by source" : "Personal expenses by category")}<div class="scroll"><table><thead><tr><th>${type === "income" ? "Source" : "Category"}</th><th class="num">Month</th><th class="num">Share</th><th class="num">Year</th><th class="num">Share</th></tr></thead><tbody>` +
        names
          .map(
            (n) =>
              `<tr><td>${esc(n)}</td><td class="num">${money(mo.get(n))}</td><td class="num">${pct(totalM ? mo.get(n) / totalM : 0)}</td><td class="num">${money(yr.get(n))}</td><td class="num">${pct(totalY ? yr.get(n) / totalY : 0)}</td></tr>`,
          )
          .join("") +
        `<tr class="totalrow"><td>Total</td><td class="num">${money(totalM)}</td><td></td><td class="num">${money(totalY)}</td><td></td></tr></tbody></table></div></article>`
      );
    }
    const cols = [
      "income",
      "personal",
      "family",
      "savings",
      "upi",
      "card",
      "repayment",
      "cash",
    ];
    return `<article class="card">${cardhead("Period summary", "Net savings deduct UPI expenses and the previous month’s card bill.")}<div class="detail"><span>Total accumulated savings through ${titleMonth()}</span><b>${money(s.accumulatedSavings)}</b></div><div class="scroll"><table><thead><tr><th>Measure</th><th class="num">${titleMonth()}</th><th class="num">Full year · ${y}</th></tr></thead><tbody>${metrics.map(([k, n, format = money]) => `<tr><td>${n}</td><td class="num">${format(s[k])}</td><td class="num">${format(annual[k])}</td></tr>`).join("")}</tbody></table></div><p class="hint">Savings rate uses total income. The after-family rate uses income less family contributions. The full-year next bill is December’s card spending.</p></article>
 <article class="card panel">${cardhead("Month by month", String(y))}<div class="scroll"><table><thead><tr><th>Month</th>${["Income", "Personal", "Family", "Savings", "UPI", "Card spend", "Repayment", "Net cash"].map((n) => `<th class="num">${n}</th>`).join("")}</tr></thead><tbody>${[...months, annual].map((m, i) => `<tr class="${i === 12 ? "totalrow" : ""}"><td>${MONTHS[i] || "Total"}</td>${cols.map((k) => `<td class="num">${money(m[k])}</td>`).join("")}</tr>`).join("")}</tbody></table></div></article>
 ${reportGroups(
   "expense",
   book.categories.filter((n) => n !== book.family),
 )}${reportGroups("income", book.sources)}`;
  }
  function settings() {
    function list(kind) {
      return `<article class="card">${cardhead(kind === "categories" ? "Expense categories" : "Income sources", "Select a name to rename it across your ledger.")}<div class="wrap">${book[kind].map((v, i) => `<button class="listedit" data-list="${kind}" data-index="${i}">${esc(v)}</button>`).join("")}<button data-list="${kind}" data-index="-1">＋ Add</button></div></article>`;
    }
    const syncPanel = `<article class="card">${cardhead("Device sync", connection ? esc(connection.repo) : "Use the same private ledger on your phone and laptop.")}<p class="muted" id="sync-message">${esc(connection ? syncDetail : "Connect this browser to see changes from your other devices.")}</p><div class="wrap">${connection ? '<button id="review-sync" ' + (conflict ? "" : "hidden") + '>Review conflict</button><button class="primary" id="pair-device">Pair another device</button><button id="refresh">Sync now</button><button id="connect">Update access</button><button id="disconnect">Disconnect</button>' : '<button id="connect" class="primary">Connect this device</button>'}</div></article>`;
    const recoveryRepo = repositoryName(
      connection?.repo || checkpoint()?.repo || "",
    );
    const recoverLink = recoveryRepo
      ? '<a target="_blank" rel="noopener noreferrer" href="https://github.com/' +
        esc(recoveryRepo) +
        '">Open private repository ↗</a>'
      : "";
    const bytes = new TextEncoder().encode(JSON.stringify(book)).length;
    const usage = (bytes / 1000).toLocaleString("en", {
      maximumFractionDigits: 1,
    });
    const publicUrl =
      location.protocol === "https:"
        ? location.origin + location.pathname
        : "https://rohithmakam.github.io/folio-expense-tracker/";
    const sharing = `<article class="card">${cardhead("Share Folio")}<p class="muted">Send this app link to someone who wants their own ledger. Use pairing codes only for your own devices.</p><label class="field">Public app link<input id="share-url" readonly value="${esc(publicUrl)}"></label><button id="copy-public">Copy app link</button></article>`;
    return `<div class="settings">${syncPanel}<article class="card">${cardhead("Workbook & backups")}<p class="muted">Download a JSON backup to keep all entries and lists outside this browser. Restore it with Import file.</p><p class="hint">${book.entries.length} entries · ${usage} KB of ledger data</p><div class="wrap"><button data-import>Import file</button><button data-export>Download backup</button></div><p class="hint">For recovery without the live site, choose <b>Code → Download ZIP</b> in your private repository. Import that ZIP in a saved copy of Folio. ${recoverLink}</p></article>${sharing}${list("categories")}${list("sources")}</div>`;
  }
  function render() {
    const previousPage = page;
    page = location.hash.slice(1);
    if (!["overview", "ledger", "reports", "settings"].includes(page))
      page = "overview";
    $("#title").textContent = {
      overview: "Monthly overview",
      ledger: "Transaction ledger",
      reports: "Financial reports",
      settings: "Ledger settings",
    }[page];
    const nav = $("nav");
    for (const [index, a] of [...nav.querySelectorAll("a")].entries()) {
      if (a.hash === "#" + page) {
        a.setAttribute("aria-current", "page");
        nav.style.setProperty("--slot", index);
      } else a.removeAttribute("aria-current");
    }
    $(".datepick").hidden = page === "settings";
    paintStatus();
    if (previousPage && previousPage !== page && window.scrollY > 0)
      window.scrollTo(0, 0);
    const view = $("#view");
    view.innerHTML = { overview, ledger, reports, settings }[page]();
    if (
      previousPage !== page &&
      view.animate &&
      window.matchMedia("(prefers-reduced-motion: no-preference)").matches
    ) {
      view.getAnimations().forEach((animation) => animation.cancel());
      view.animate(
        [
          { opacity: 0.88, transform: "translateY(4px)" },
          { opacity: 1, transform: "translateY(0)" },
        ],
        { duration: 190, easing: "cubic-bezier(0.2, 0.75, 0.2, 1)" },
      );
    }
    if (page === "overview" && !book.entries.length) {
      $("#view [data-import]")?.remove();
      $("#view").insertAdjacentHTML(
        "afterbegin",
        '<div class="welcome"><span><b>Open your ledger</b><small>Connect to your private ledger or import an Excel file.</small></span><div class="wrap"><button id="connect" class="primary">Connect this device</button><button data-import>Import workbook</button></div></div>',
      );
    }
    if (damaged)
      $("#view").insertAdjacentHTML(
        "afterbegin",
        '<p class="error">Browser storage is unavailable or contains an unreadable ledger. Export a backup before using a new browser profile.</p>',
      );
  }
  function installBook(next) {
    if (next.reportPeriod && next.reportPeriod !== book.reportPeriod)
      applyPeriod(next.reportPeriod);
    book = next;
  }
  function applyPeriod(value) {
    period = value;
    $("#period").value = value;
    pageLimit = 100;
  }
  async function selectReportPeriod(value) {
    if (!validReportPeriod(value) || book.reportPeriod === value) {
      $("#period").value = period;
      return;
    }
    try {
      await commit({ ...book, version: 2, reportPeriod: value });
    } catch (error) {
      $("#period").value = period;
      showError(error);
    }
  }

  async function commit(next) {
    if (busy) throw Error("A save is in progress.");
    if ($("#dialog").open && dialogBase !== saved)
      throw Error(
        "Another tab changed the ledger. Reopen the form to review the latest entries.",
      );
    await persist({ book: checkBook(next) });
    $("#dialog").close();
    render();
    if (connection) {
      conflict = null;
      setSync("Sync pending", "Your edit is saved on this device.");
      void synchronize(true);
    } else tell("Saved on this device.");
  }
  function openEntry(id, kind, temporary) {
    const original = id ? book.entries.find((r) => r.id === id) : null;
    const r = temporary ||
      original || {
        date: isoToday.startsWith(period) ? isoToday : period + "-01",
        type: "expense",
        note: "",
        group: book.categories[0],
        method: "UPI",
      };
    const type = kind || r.type;
    modal(
      id ? "Edit entry" : "Add entry",
      `<form id="entryForm"><label class="field">Entry type<select name="type">${["expense", "income"].map((t) => `<option value="${t}" ${type === t ? "selected" : ""}>${t === "income" ? "Income" : "Expense"}</option>`)}</select></label><div class="dual"><label class="field">Date<input name="date" type="date" required value="${esc(r.date)}"></label><label class="field">Amount (₹)<input name="amount" type="number" step=".01" required inputmode="decimal" value="${r.cents == null ? "" : r.cents / 100}"></label></div><label class="field">${type === "income" ? "Income source" : "Expense category"}<select name="group">${options(type === "income" ? book.sources : book.categories, r.group)}</select></label><label class="field">${type === "income" ? "Note" : "What did you spend on?"}<input name="note" value="${esc(r.note)}" placeholder="Optional note"></label>${type === "expense" ? `<label class="field">Payment method<select name="method">${options(["UPI", "Credit Card"], r.method)}</select><small>Record card purchases once. Repayment is calculated next month.</small></label>` : ""}<div class="end">${id ? '<button type="button" id="delete" class="danger">Delete</button>' : ""}<button type="button" data-close>Cancel</button><button class="primary">Save entry</button></div></form>`,
    );
    const f = $("#entryForm");
    f.elements.type.onchange = () =>
      openEntry(id, f.elements.type.value, {
        ...r,
        date: f.elements.date.value,
        cents: f.elements.amount.value
          ? Math.round(Number(f.elements.amount.value) * 100)
          : null,
        note: f.elements.note.value,
      });
    f.onsubmit = async (e) => {
      e.preventDefault();
      try {
        const d = Object.fromEntries(new FormData(f));
        const next = structuredClone(book),
          row = {
            id: id || crypto.randomUUID(),
            type,
            date: d.date,
            group: d.group,
            note: d.note.trim(),
            cents: Math.round(Number(d.amount) * 100),
          };
        if (type === "expense") row.method = d.method;
        if (id) next.entries[next.entries.findIndex((v) => v.id === id)] = row;
        else next.entries.push(row);
        await commit(next);
        if (!next.reportPeriod) {
          applyPeriod(row.date.slice(0, 7));
          render();
        }
      } catch (e) {
        showError(e);
      }
    };
    if (id)
      $("#delete").onclick = () =>
        confirmChange(
          "Delete this entry?",
          `${esc(original.note || original.group)} · ${money(original.cents)} · ${original.date}`,
          "Delete entry",
          () => {
            const next = structuredClone(book);
            next.entries = next.entries.filter((v) => v.id !== id);
            return commit(next);
          },
        );
  }
  function showError(e) {
    if ($("#dialog").open) $("#dialogerror").textContent = e.message;
    else tell(e.message);
  }
  function confirmChange(title, copy, label, action) {
    modal(
      title,
      `<p class="muted">${copy}</p><div class="end"><button data-close>Cancel</button><button class="primary" id="confirm">${label}</button></div>`,
    );
    $("#confirm").onclick = async () => {
      const b = $("#confirm");
      b.disabled = true;
      try {
        await action();
      } catch (e) {
        showError(e);
      } finally {
        b.disabled = false;
      }
    };
  }
  function editList(kind, i) {
    const old = book[kind][i];
    modal(
      old ? "Rename item" : "Add item",
      `<form id="listForm"><label class="field">Name<input name="name" required maxlength="100" value="${esc(old || "")}"></label><div class="end"><button data-close type="button">Cancel</button><button class="primary">Save</button></div></form>`,
    );
    $("#listForm").onsubmit = async (e) => {
      e.preventDefault();
      try {
        const value = e.target.elements.name.value.trim();
        if (
          !value ||
          book[kind].some(
            (s, j) => j !== i && s.toLowerCase() === value.toLowerCase(),
          )
        )
          throw Error("Choose a unique, non-empty name.");
        const next = structuredClone(book);
        if (old) {
          next[kind][i] = value;
          for (const r of next.entries)
            if (
              r.group === old &&
              r.type === (kind === "sources" ? "income" : "expense")
            )
              r.group = value;
          if (kind === "categories" && next.family === old) next.family = value;
        } else next[kind].push(value);
        await commit(next);
      } catch (e) {
        showError(e);
      }
    };
  }
  function exportFile() {
    if (damaged && recoveryText === null)
      throw Error(
        "No readable local ledger is available. Recover the synced file from your private repository.",
      );
    const contents = damaged ? recoveryText : JSON.stringify(book, null, 2);
    const url = URL.createObjectURL(
      new Blob([contents], { type: "application/json" }),
    );
    const a = document.createElement("a");
    a.href = url;
    a.download =
      (damaged ? "folio-unreadable-copy-" : "folio-backup-") +
      isoToday +
      ".json";
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }
  function importFile() {
    modal(
      "Import a ledger",
      `<p class="muted">Choose your expense tracker (.xlsx) or a Folio backup (.json or private repository .zip).</p><label class="field">Ledger file<input id="file" type="file" accept=".xlsx,.json,.zip"></label>`,
    );
    $("#file").onchange = async (e) => {
      try {
        const file = e.target.files[0];
        if (!file) return;
        if (/\.xlsx$/i.test(file.name) && file.size > 20 * 1024 * 1024)
          throw Error("Choose a workbook smaller than 20 MB.");
        const next = /\.xlsx$/i.test(file.name)
          ? await importExcel(file)
          : /\.zip$/i.test(file.name)
            ? await importRepository(file)
            : checkBook(JSON.parse(await file.text()));
        const importPeriod =
          next.reportPeriod ||
          next.entries
            .reduce(
              (latest, row) => (row.date > latest ? row.date : latest),
              "",
            )
            .slice(0, 7);
        confirmChange(
          "Import this ledger?",
          `The file has <b>${next.entries.length} entries</b>. Importing replaces the ${book.entries.length} entries in this ledger${connection ? " and updates the connected private repository" : ""}.`,
          "Import ledger",
          async () => {
            await commit(next);
            if (importPeriod) {
              applyPeriod(importPeriod);
              render();
            }
          },
        );
      } catch (e) {
        showError(e);
      }
    };
  }
  async function showPairing() {
    if (!connection) throw Error("Connect this device first.");
    const access = connection;
    modal(
      "Pair another device",
      '<p class="muted">Preparing your private setup…</p>',
    );
    const form = $("#modal").firstElementChild;
    const pairing = await makePairing(access);
    if (!$("#dialog").open || !form.isConnected || connection !== access)
      return;
    const url = new URL(
      location.protocol === "https:"
        ? location.origin + location.pathname
        : "https://rohithmakam.github.io/folio-expense-tracker/",
    );
    url.hash = "pair=" + pairing.packet;
    const qr = qrcode(0, "M");
    qr.addData(url.href);
    qr.make();
    modal(
      "Pair another device",
      `<p class="muted">Scan with your phone’s camera. On your phone, open Folio and enter the pairing code from this screen.</p><div id="pair-qr" class="pair-qr">${qr.createSvgTag({ scalable: true, cellSize: 4, margin: 20 })}</div><button id="show-code">Show pairing code</button><p id="pair-code" class="pair-code" hidden></p><p class="hint">Folio accepts this setup for 10 minutes. Paired devices share this ledger token. Keep the code private.</p><div class="end"><button id="copy-pair">Copy setup link</button><button data-close>Done</button></div>`,
    );
    $("#show-code").onclick = () => {
      const show = $("#pair-code").hidden;
      $("#pair-code").hidden = !show;
      $("#pair-qr").hidden = show;
      $("#pair-code").textContent = show ? pairing.code : "";
      $("#show-code").textContent = show
        ? "Show QR again"
        : "Show pairing code";
    };
    $("#copy-pair").onclick = async () => {
      try {
        await navigator.clipboard.writeText(url.href);
        $("#copy-pair").textContent = "Link copied";
      } catch {
        showError(
          Error("Clipboard access is unavailable. Scan the QR code instead."),
        );
      }
    };
  }
  function handleRoute() {
    if (!location.hash.startsWith("#pair=")) {
      render();
      return;
    }
    const packet = location.hash.slice(6);
    history.replaceState(
      null,
      "",
      location.pathname + location.search + "#settings",
    );
    render();
    modal(
      "Pair this device",
      `<p class="muted">Enter the code from your connected device to open its private ledger here.</p><form id="pairForm"><label class="field">Pairing code<input name="code" maxlength="16" autocomplete="off" autocapitalize="characters" spellcheck="false" placeholder="XXXX-XXXX-XXXX" required></label><label class="trust"><input name="remember" type="checkbox" checked> Remember on this personal device</label><small class="sync-help">This saves ledger access between visits. Disconnect to remove it.</small><div class="end"><button type="button" data-close>Cancel</button><button class="primary">Pair device</button></div></form>`,
    );
    const f = $("#pairForm");
    bindConnection(f, () => openPairing(packet, f.elements.code.value));
  }
  function syncDialog() {
    const remembered = connection?.repo || checkpoint()?.repo || "";
    const tokenSettings =
      "https://github.com/settings/personal-access-tokens/new";
    const tokenParameters = new URLSearchParams({
      name:
        "Folio device " +
        new Date().toISOString().slice(0, 10) +
        " " +
        crypto.randomUUID().slice(0, 4),
      description: "Sync my private Folio ledger",
      contents: "write",
      expires_in: "90",
    });
    modal(
      "Connect this device",
      `<form id="syncForm"><p class="muted">Use a private repository in your own GitHub account to sync your devices.</p><p class="hint">New to Folio? <a href="https://github.com/new?name=folio-private-ledger" target="_blank" rel="noopener noreferrer">Create a repository ↗</a>, choose <b>Private</b> and add a README. Then paste its address below.</p><label class="field">Your private repository<input name="repo" value="${esc(remembered)}" placeholder="your-username/folio-private-ledger" autocapitalize="none" spellcheck="false" required></label><p class="hint"><span id="token-step">Enter your repository to set up a device token.</span><span id="token-details" hidden><a id="token-link" target="_blank" rel="noopener noreferrer">Create a device token on GitHub ↗</a>. Choose <b>Only select repositories</b>, select this ledger, grant <b>Contents · Read and write</b>, then paste the token below.</span></p><label class="field">GitHub device token<input name="token" type="password" autocomplete="off" required></label><label class="trust"><input name="remember" type="checkbox"> Remember on this personal device</label><small class="sync-help">Remembering saves the token in this browser between visits. Disconnect to remove it.</small><div class="end"><button type="button" data-close>Cancel</button><button class="primary">Connect</button></div></form>`,
    );
    const f = $("#syncForm");
    function updateTokenLink() {
      const repo = repositoryName(f.elements.repo.value);
      $("#token-step").hidden = !!repo;
      $("#token-details").hidden = !repo;
      if (repo) {
        tokenParameters.set("target_name", repo.split("/")[0]);
        $("#token-link").href = tokenSettings + "?" + tokenParameters;
      } else $("#token-link").removeAttribute("href");
    }
    f.elements.repo.addEventListener("input", updateTokenLink);
    updateTokenLink();
    bindConnection(f, () => ({
      repo: f.elements.repo.value,
      token: f.elements.token.value,
    }));
  }
  function bindConnection(f, credentials) {
    f.onsubmit = async (e) => {
      e.preventDefault();
      const btn = f.querySelector(".primary");
      btn.disabled = true;
      const start = saved,
        remember = f.elements.remember.checked;
      try {
        const access = await credentials();
        const { session, remote } = await connectRepo(
          access.repo,
          access.token,
        );
        if (!$("#dialog").open || !f.isConnected) return;
        async function finish(mode) {
          if (start !== saved)
            throw Error(
              "Your local ledger changed. Reopen Connect to review it.",
            );
          if (mode !== "resume") {
            const updates = {
              base: {
                repo: session.repo,
                sha: mode === "combine" ? null : session.sha,
                book: mode === "combine" ? newBook() : remote || book,
              },
            };
            if (mode === "load") updates.book = remote;
            await persist(updates);
          }
          join(session, remember);
          $("#dialog").close();
          setSync("Checking…", "Checking for updates.");
          render();
          void synchronize(true);
        }
        const prior = checkpoint();
        if (remote && prior?.repo === session.repo) {
          await finish("resume");
          return;
        }
        if (remote && (sameValue(book, remote) || sameValue(book, newBook()))) {
          await finish("load");
          return;
        }
        if (remote) {
          modal(
            "Connect existing ledger",
            `<p class="muted">This device has ${book.entries.length} entries. Your private ledger has ${remote.entries.length}. Combine to keep entries unique to either copy, or load the private ledger to replace this device’s copy.</p><div class="end"><button id="load-shared">Load private ledger</button><button class="primary" id="combine-shared">Combine entries</button></div>`,
          );
          for (const [id, mode] of [
            ["load-shared", "load"],
            ["combine-shared", "combine"],
          ])
            $("#" + id).onclick = async () => {
              try {
                await finish(mode);
              } catch (e) {
                showError(e);
              }
            };
        } else
          confirmChange(
            "Start private sync?",
            `Save ${book.entries.length} entries to ${esc(session.repo)} and sync future changes?`,
            "Start sync",
            async () => {
              await pushBook(session, book);
              await finish("created");
            },
          );
      } catch (e) {
        showError(e);
      } finally {
        btn.disabled = false;
      }
    };
  }
  $("#period").onchange = (e) => selectReportPeriod(e.target.value);
  $("#add").onclick = () => {
    if (!busy) openEntry(null, typeFilter === "income" ? "income" : "expense");
  };
  document.addEventListener("click", async (e) => {
    const b = e.target.closest("button");
    if (!b) return;
    if (b.hasAttribute("data-close")) {
      $("#dialog").close();
      return;
    }
    if (busy) {
      tell("Finishing the current save.");
      return;
    }
    try {
      if (b.id === "copy-public") {
        const input = $("#share-url");
        try {
          await navigator.clipboard.writeText(input.value);
          tell("Public app link copied.");
        } catch {
          input.focus();
          input.select();
          tell("Copy the selected app link.");
        }
      } else if (b.dataset.edit) openEntry(b.dataset.edit);
      else if (b.dataset.month)
        await selectReportPeriod(
          period.slice(0, 5) + b.dataset.month.padStart(2, "0"),
        );
      else if (b.dataset.type) {
        typeFilter = b.dataset.type;
        pageLimit = 100;
        render();
      } else if (b.dataset.list) editList(b.dataset.list, +b.dataset.index);
      else if (b.hasAttribute("data-import")) importFile();
      else if (b.hasAttribute("data-export")) exportFile();
      else if (b.id === "more") {
        pageLimit += 100;
        $("#results").innerHTML = results();
      } else if (b.id === "connect") syncDialog();
      else if (b.id === "disconnect") {
        forgetAccess();
        render();
        tell("Disconnected. Your local copy is saved.");
      } else if (b.id === "refresh") void synchronize(true);
      else if (b.id === "review-sync") reviewConflict();
      else if (b.id === "pair-device") await showPairing();
    } catch (err) {
      showError(err);
    }
  });
  document.addEventListener("input", (e) => {
    if (e.target.id === "search") {
      search = e.target.value;
      pageLimit = 100;
      $("#results").innerHTML = results();
    }
  });
  document.addEventListener("change", (e) => {
    if (e.target.id === "scope" || e.target.id === "methodfilter") {
      scope = $("#scope").value;
      methodFilter = $("#methodfilter").value;
      pageLimit = 100;
      $("#results").innerHTML = results();
    }
  });
  window.addEventListener("hashchange", handleRoute);
  window.addEventListener("storage", async (e) => {
    if (!db || e.key !== noticeKey || e.newValue === saved) return;
    try {
      const state = await readDeviceLedger(db);
      if (state.revision === saved) return;
      installBook(checkBook(state.book));
      saved = state.revision;
      base = validBase(state.base);
      conflict = null;
      render();
    } catch {
      tell("Could not read the update from another tab. Reload Folio.");
    }
  });
  try {
    connection = loadAccess();
    if (connection) setSync("Checking…", "Connecting to your private ledger.");
  } catch {
    tell("Reconnect this device in Settings to resume sync.");
  }
  window.addEventListener("online", () => void synchronize(true));
  window.addEventListener("focus", () => void synchronize());
  document.addEventListener("visibilitychange", () => {
    if (!document.hidden) void synchronize(true);
  });
  window.addEventListener("storage", (e) => {
    if (e.key === accessKey) {
      try {
        connection = loadAccess();
        conflict = null;
        setSync("Checking…");
        render();
        void synchronize(true);
      } catch {
        forgetAccess();
        render();
      }
    }
  });
  setInterval(() => void synchronize(), 10000);
  handleRoute();
  void synchronize(true);
})();
