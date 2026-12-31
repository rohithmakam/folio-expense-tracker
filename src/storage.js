// Ledger and merge checkpoint advance together. A revision check prevents a
// stale tab from replacing newer local edits, including when a device is offline.
async function openFolioDatabase() {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open("folio.personal.ledger", 1);
    request.onupgradeneeded = () => request.result.createObjectStore("state");
    request.onerror = () => reject(request.error);
    request.onsuccess = () => resolve(request.result);
  });
}

function ledgerTransaction(db, mode, action) {
  return new Promise((resolve, reject) => {
    const transaction = db.transaction("state", mode);
    const store = transaction.objectStore("state");
    const read = store.get("revision");
    let result, failure;
    read.onsuccess = () => {
      try {
        result = action(store, read.result);
      } catch (error) {
        failure = error;
        transaction.abort();
      }
    };
    transaction.oncomplete = () => resolve(result());
    transaction.onabort = () =>
      reject(
        failure ||
          transaction.error ||
          Error("Could not save the ledger on this device."),
      );
  });
}

function readDeviceLedger(db, initial) {
  return ledgerTransaction(
    db,
    initial ? "readwrite" : "readonly",
    (store, revision) => {
      if (revision === undefined && initial) {
        const state = initial();
        revision = crypto.randomUUID();
        store.put(state.book, "book");
        store.put(state.base, "base");
        store.put(revision, "revision");
      }
      const book = store.get("book"),
        base = store.get("base");
      return () => ({ revision, book: book.result, base: base.result });
    },
  );
}

function writeDeviceLedger(db, expected, updates) {
  return ledgerTransaction(db, "readwrite", (store, revision) => {
    if (revision !== expected)
      throw Error(
        "Another tab changed this ledger. Reopen the form to review the latest entries.",
      );
    for (const [key, value] of Object.entries(updates)) store.put(value, key);
    const next = crypto.randomUUID();
    store.put(next, "revision");
    return () => next;
  });
}
