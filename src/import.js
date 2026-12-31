// Excel workbooks and GitHub repository backups both use ZIP archives.
async function archiveParts(file) {
  const bytes = new Uint8Array(await file.arrayBuffer());
  const view = new DataView(bytes.buffer);
  const u16 = (p) => view.getUint16(p, true),
    u32 = (p) => view.getUint32(p, true);
  if (bytes.length < 22) throw Error("Choose a valid ZIP archive.");
  let end = bytes.length - 22;
  while (end >= Math.max(0, bytes.length - 65557) && u32(end) !== 0x06054b50)
    end--;
  if (end < 0 || u32(end) !== 0x06054b50)
    throw Error("Choose a valid ZIP archive.");
  const parts = new Map(),
    decode = new TextDecoder();
  let pos = u32(end + 16);
  for (let i = 0; i < u16(end + 10); i++) {
    if (u32(pos) !== 0x02014b50) throw Error("The workbook is damaged.");
    const name = decode.decode(bytes.slice(pos + 46, pos + 46 + u16(pos + 28)));
    parts.set(name, {
      offset: u32(pos + 42),
      size: u32(pos + 20),
      raw: u32(pos + 24),
      method: u16(pos + 10),
    });
    pos += 46 + u16(pos + 28) + u16(pos + 30) + u16(pos + 32);
  }
  async function readBytes(name, maximum) {
    const part = parts.get(name);
    if (!part) return null;
    if (part.raw > maximum)
      throw Error("The file in this archive exceeds its expected size.");
    const begin =
      part.offset + 30 + u16(part.offset + 26) + u16(part.offset + 28);
    const blob = new Blob([bytes.subarray(begin, begin + part.size)]);
    if (part.method === 0) return new Uint8Array(await blob.arrayBuffer());
    if (part.method !== 8) throw Error("Unsupported ZIP compression.");
    return new Uint8Array(
      await new Response(
        blob.stream().pipeThrough(new DecompressionStream("deflate-raw")),
      ).arrayBuffer(),
    );
  }
  return { names: [...parts.keys()], readBytes };
}
async function importRepository(file) {
  const zip = await archiveParts(file);
  const roots = zip.names.filter((name) =>
    /^(?:[^/]+\/)?folio-ledger\.json$/.test(name),
  );
  if (roots.length !== 1)
    throw Error("Choose a ZIP downloaded from your private Folio repository.");
  const path = roots[0],
    prefix = path.slice(0, -dataPath.length);
  const obj = JSON.parse(
    new TextDecoder().decode(await zip.readBytes(path, Infinity)),
  );
  if (obj.format !== storageFormat) return checkBook(obj);
  return assembleParts(obj, async (i) => {
    const part = await zip.readBytes(
      prefix + partsDirectory + "/" + partName(i),
      partBytes,
    );
    if (!part) throw Error("The repository ZIP is missing a ledger part.");
    return part;
  });
}
async function workbookParts(file) {
  const zip = await archiveParts(file);
  return async function xml(name) {
    const bytes = await zip.readBytes(name, 25 * 1024 * 1024);
    if (!bytes) return null;
    const source = new TextDecoder().decode(bytes);
    const doc = new DOMParser().parseFromString(source, "application/xml");
    if (doc.querySelector("parsererror"))
      throw Error("The workbook contains an unreadable worksheet.");
    return doc;
  };
}
async function importExcel(file) {
  const xml = await workbookParts(file);
  const wb = await xml("xl/workbook.xml"),
    rel = await xml("xl/_rels/workbook.xml.rels");
  if (!wb || !rel) throw Error("Choose the expense tracker Excel workbook.");
  const paths = new Map(
    [...rel.querySelectorAll("Relationship")].map((r) => [
      r.getAttribute("Id"),
      r.getAttribute("Target"),
    ]),
  );
  const tabs = new Map(
    [...wb.querySelectorAll("sheet")].map((s) => [
      s.getAttribute("name"),
      paths.get(s.getAttribute("r:id")),
    ]),
  );
  const ss = await xml("xl/sharedStrings.xml");
  const strings = ss
    ? [...ss.querySelectorAll("si")].map((x) =>
        [...x.querySelectorAll("t")].map((t) => t.textContent).join(""),
      )
    : [];
  async function read(name) {
    if (!tabs.has(name)) throw Error("Missing required worksheet: " + name);
    const target = new URL(
      tabs.get(name),
      "https://workbook.invalid/xl/",
    ).pathname.slice(1);
    const sheet = await xml(target);
    if (!sheet) throw Error("Could not find worksheet " + name);
    return [...sheet.querySelectorAll("sheetData > row")].map((row) => {
      const fields = { row: Number(row.getAttribute("r")) };
      for (const cell of row.querySelectorAll("c")) {
        const key = cell.getAttribute("r").replace(/\d/g, "");
        const value = cell.querySelector("v")?.textContent || "";
        switch (cell.getAttribute("t")) {
          case "s":
            fields[key] = strings[Number(value)];
            break;
          case "inlineStr":
            fields[key] = [...cell.querySelectorAll("is t")]
              .map((t) => t.textContent)
              .join("");
            break;
          default:
            fields[key] = value;
        }
      }
      return fields;
    });
  }
  const lists = await read("Lists"),
    book = newBook();
  if (tabs.has("Summary")) {
    const summary = await read("Summary");
    const year = Number(summary.find((row) => row.row === 3)?.B);
    const label = summary
      .find((row) => row.row === 4)
      ?.B?.trim()
      .toLowerCase();
    const match = lists.find(
      (row) =>
        row.row >= 2 &&
        row.row <= 13 &&
        label &&
        row.C?.trim().toLowerCase() === label,
    );
    if (Number.isInteger(year) && match) {
      const period =
        String(year) + "-" + String(match.row - 1).padStart(2, "0");
      if (validReportPeriod(period)) {
        book.version = 2;
        book.reportPeriod = period;
      }
    }
  }
  book.categories = lists
    .filter((r) => r.row >= 2 && r.row <= 14 && r.A)
    .map((r) => r.A);
  book.family = lists.find((r) => r.row === 3)?.A;
  book.sources = lists
    .filter((r) => r.row >= 2 && r.row <= 9 && r.E)
    .map((r) => r.E);
  const is1904 = ["1", "true"].includes(
    wb.querySelector("workbookPr")?.getAttribute("date1904"),
  );
  for (const type of ["expense", "income"]) {
    const tab = type === "expense" ? "Expenses" : "Income";
    for (const r of await read(tab)) {
      if (r.row < 5 || ![r.A, r.B, r.C, r.D].some(Boolean)) continue;
      try {
        if (!r.A || !r.B || !r.D || !Number.isFinite(Number(r.D)))
          throw Error();
        const date = /^\d{4}-\d\d-\d\d/.test(r.A)
          ? r.A.slice(0, 10)
          : new Date(
              (Math.floor(Number(r.A)) - (is1904 ? 24107 : 25569)) * 86400000,
            )
              .toISOString()
              .slice(0, 10);
        const names = type === "expense" ? book.categories : book.sources;
        if (!names.includes(r.B)) names.push(r.B);
        const entry = {
          id: type + "-" + r.row,
          type,
          date,
          group: r.B,
          note: r.C || "",
          cents: Math.round(Number(r.D) * 100),
        };
        if (type === "expense") {
          entry.method = r.E || "UPI";
          if (!["UPI", "Credit Card"].includes(entry.method)) throw Error();
        }
        book.entries.push(entry);
      } catch {
        throw Error(
          "Check the date, amount, group and payment method on " +
            tab +
            " row " +
            r.row +
            ".",
        );
      }
    }
  }
  return checkBook(book);
}
