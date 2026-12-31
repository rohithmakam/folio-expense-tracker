import { strict as assert } from "node:assert";
import { webcrypto } from "node:crypto";
import { readFileSync } from "node:fs";
import test from "node:test";
import vm from "node:vm";

const code = ["model", "sync"]
  .map((name) =>
    readFileSync(new URL("./src/" + name + ".js", import.meta.url), "utf8"),
  )
  .join("\n");
function runtime(fetch) {
  return vm.runInNewContext(
    code +
      ";({newBook, assembleParts, partName, partBytes, storageFormat, readShared, gitBlobId});",
    {
      fetch,
      crypto: webcrypto,
      TextDecoder,
      TextEncoder,
      Uint8Array,
      atob,
      btoa,
      AbortSignal,
    },
  );
}
function sample(api) {
  const book = api.newBook();
  const row = {
    id: "one",
    type: "expense",
    date: "2026-01-01",
    group: "Food",
    method: "UPI",
    cents: 123,
    note: "",
  };
  book.entries.push(row);
  const prefix = Buffer.byteLength(
    JSON.stringify(book).split('"note":"')[0] + '"note":"',
  );
  row.note = "x".repeat(api.partBytes - prefix - 1) + "🍋".repeat(150000) + "₹";
  return book;
}
test("A multi-file ledger round-trips UTF-8 across file boundaries and rejects incomplete parts", async () => {
  const api = runtime(),
    book = sample(api),
    bytes = Buffer.from(JSON.stringify(book));
  assert.equal(bytes[api.partBytes - 1], 0xf0);
  const index = {
    format: api.storageFormat,
    tree: "a".repeat(40),
    bytes: bytes.length,
    parts: Math.ceil(bytes.length / api.partBytes),
  };
  const get = (i) => bytes.subarray(i * api.partBytes, (i + 1) * api.partBytes);
  assert.equal(
    JSON.stringify(await api.assembleParts(index, get)),
    JSON.stringify(book),
  );
  await assert.rejects(
    api.assembleParts(index, (i) => get(i).subarray(i === 1 ? 1 : 0)),
    /incomplete/,
  );
  await assert.rejects(
    api.assembleParts({ ...index, parts: index.parts - 1 }, get),
    /incomplete/,
  );
});
test("Partial downloads can retry and an unchanged remote revision is reused", async () => {
  const objects = new Map(),
    session = { repo: "test/private", token: "fixture" };
  let interrupt = true,
    reads = 0;
  const api = runtime(async (url) => {
    const path = url.split("/test/private")[1];
    const object = objects.get(path);
    assert.ok(object, path);
    if (path.startsWith("/git/blobs/")) {
      reads++;
      if (interrupt && reads === 2) throw Error("Interrupted");
    }
    return Response.json(object);
  });
  const book = sample(api),
    bytes = Buffer.from(JSON.stringify(book)),
    tree = [];
  for (let start = 0; start < bytes.length; start += api.partBytes) {
    const chunk = bytes.subarray(start, start + api.partBytes),
      sha = await api.gitBlobId(chunk);
    tree.push({ type: "blob", path: api.partName(tree.length), sha });
    objects.set("/git/blobs/" + sha, {
      encoding: "base64",
      content: chunk.toString("base64"),
    });
  }
  const directory = "b".repeat(40),
    index = {
      format: api.storageFormat,
      tree: directory,
      bytes: bytes.length,
      parts: tree.length,
    };
  objects.set("/git/trees/" + directory, { tree, truncated: false });
  objects.set("/contents/folio-ledger.json", {
    sha: "index",
    encoding: "base64",
    content: Buffer.from(JSON.stringify(index)).toString("base64"),
  });
  await assert.rejects(api.readShared(session), /Interrupted/);
  assert.equal(session.cache, undefined);
  interrupt = false;
  assert.equal(
    JSON.stringify(await api.readShared(session)),
    JSON.stringify(book),
  );
  const first = reads;
  await api.readShared(session);
  assert.equal(reads, first);
  const legacy = api.newBook();
  objects.set("/contents/folio-ledger.json", {
    sha: "original",
    encoding: "base64",
    content: Buffer.from(JSON.stringify(legacy)).toString("base64"),
  });
  assert.equal(
    JSON.stringify(await api.readShared(session)),
    JSON.stringify(legacy),
  );
});
