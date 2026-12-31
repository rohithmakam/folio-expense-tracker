// Access is limited to the private repository the user selects. Each update
// supplies the previously read blob SHA so GitHub rejects stale writes.
const dataPath = "folio-ledger.json";
const partBytes = 512 * 1024;
const partsDirectory = "folio-ledger-parts";
const storageFormat = "folio-segmented-v1";
let connection = null;
async function github(session, path, options = {}) {
  const response = await fetch(
    "https://api.github.com/repos/" + session.repo + path,
    {
      cache: "no-store",
      redirect: "error",
      signal: AbortSignal.timeout(15000),
      referrerPolicy: "no-referrer",
      ...options,
      headers: {
        Accept: "application/vnd.github+json",
        Authorization: "Bearer " + session.token,
        "Content-Type": "application/json",
      },
    },
  );
  if (!response.ok) {
    const message =
      response.status === 409 || response.status === 422
        ? "The shared ledger changed during upload. Folio will retry."
        : "GitHub returned " +
          response.status +
          ". Check the private repository, token access and network.";
    const error = Error(message);
    error.status = response.status;
    throw error;
  }
  return response.json();
}
async function assertPrivate(session) {
  const repo = await github(session, "");
  if (!repo.private)
    throw Error("Select a private repository for your financial records.");
  return repo;
}
function repositoryName(input) {
  if (typeof input !== "string") return "";
  const name = input
    .trim()
    .replace(/^https:\/\/github\.com\//i, "")
    .replace(/\/$/, "")
    .replace(/\.git$/i, "");
  return /^[a-z\d-]+\/[a-z\d_.-]+$/i.test(name) &&
    ![".", ".."].includes(name.split("/")[1])
    ? name
    : "";
}
async function connectRepo(repo, token) {
  repo = repositoryName(repo);
  if (!repo || !token.trim())
    throw Error("Enter owner/repository and a repository access token.");
  const session = { repo, token: token.trim(), sha: null };
  await assertPrivate(session);
  const remote = await readShared(session);
  return { session, remote };
}
function decodeBase64(file) {
  if (file.encoding !== "base64" || typeof file.content !== "string")
    throw Error("GitHub returned an unreadable ledger file.");
  return Uint8Array.from(atob(file.content), (ch) => ch.charCodeAt(0));
}
function encodeBase64(bytes) {
  let binary = "";
  for (let i = 0; i < bytes.length; i += 8192)
    binary += String.fromCharCode(...bytes.subarray(i, i + 8192));
  return btoa(binary);
}
function partName(i) {
  return String(i).padStart(10, "0") + ".part";
}
function validateIndex(index) {
  if (
    index.format !== storageFormat ||
    !/^[0-9a-f]{40}$/.test(index.tree) ||
    !Number.isSafeInteger(index.bytes) ||
    index.bytes < 1 ||
    index.parts !== Math.ceil(index.bytes / partBytes)
  )
    throw Error(
      "The private ledger index is incomplete. Check its revision history.",
    );
  return index;
}
async function assembleParts(index, readPart) {
  validateIndex(index);
  const decoder = new TextDecoder("utf-8", { fatal: true }),
    text = [];
  for (let i = 0; i < index.parts; i++) {
    const bytes = await readPart(i);
    if (bytes.length !== Math.min(partBytes, index.bytes - i * partBytes))
      throw Error("A ledger part is incomplete. Please try again.");
    text.push(decoder.decode(bytes, { stream: true }));
  }
  text.push(decoder.decode());
  return checkBook(JSON.parse(text.join("")));
}
async function readShared(session) {
  let file;
  try {
    file = await github(session, "/contents/" + dataPath);
  } catch (e) {
    if (e.status !== 404) throw e;
  }
  if (!file) {
    session.sha = null;
    session.index = null;
    return null;
  }
  session.sha = file.sha;
  if (session.cache?.sha === file.sha) {
    session.index = session.cache.index;
    return session.cache.book;
  }
  const blob =
    file.encoding === "base64"
      ? file
      : await github(session, "/git/blobs/" + file.sha);
  const decoded = JSON.parse(new TextDecoder().decode(decodeBase64(blob)));
  let book;
  const parts = new Map();
  session.index = null;
  if (decoded.format === storageFormat) {
    const index = validateIndex(decoded);
    const tree = await github(session, "/git/trees/" + index.tree);
    if (tree.truncated || tree.tree.length !== index.parts)
      throw Error("The ledger directory is incomplete.");
    const files = new Map(tree.tree.map((item) => [item.path, item]));
    book = await assembleParts(index, async (i) => {
      const part = files.get(partName(i));
      if (part?.type !== "blob" || !/^[0-9a-f]{40}$/.test(part.sha))
        throw Error("Missing ledger part.");
      const bytes =
        session.cache?.parts?.get(part.sha) ||
        parts.get(part.sha) ||
        decodeBase64(await github(session, "/git/blobs/" + part.sha));
      parts.set(part.sha, bytes);
      return bytes;
    });
    session.index = index;
  } else book = checkBook(decoded);
  session.cache = { sha: file.sha, index: session.index, book, parts };
  return book;
}
function gitRequest(session, path, data, method = "POST") {
  return github(session, path, { method, body: JSON.stringify(data) });
}
async function gitBlobId(bytes) {
  const prefix = new TextEncoder().encode("blob " + bytes.length + "\0");
  const data = new Uint8Array(prefix.length + bytes.length);
  data.set(prefix);
  data.set(bytes, prefix.length);
  return Array.from(
    new Uint8Array(await crypto.subtle.digest("SHA-1", data)),
    (b) => b.toString(16).padStart(2, "0"),
  ).join("");
}
async function pushSegmented(session, branch, bytes) {
  const branchPath = branch.split("/").map(encodeURIComponent).join("/");
  const head = (await github(session, "/git/ref/heads/" + branchPath)).object
    .sha;
  const parent = await github(session, "/git/commits/" + head);
  const root = await github(session, "/git/trees/" + parent.tree.sha);
  if (root.truncated)
    throw Error("GitHub returned an incomplete repository directory.");
  const file = root.tree.find((item) => item.path === dataPath);
  if ((file?.sha || null) !== (session.sha || null))
    throw Object.assign(Error("The shared ledger changed. Folio will retry."), {
      status: 409,
    });
  const prior = root.tree.find((item) => item.path === partsDirectory);
  if ((prior?.sha || null) !== (session.index?.tree || null))
    throw Error(
      "The private ledger parts directory was changed outside Folio. Check the repository history.",
    );
  const known = prior
    ? await github(session, "/git/trees/" + prior.sha)
    : { tree: [] };
  const uploaded = new Set(known.tree.map((item) => item.sha));
  const tree = [];
  const parts = new Map();
  for (let start = 0; start < bytes.length; start += partBytes) {
    const part = bytes.subarray(start, start + partBytes);
    const sha = await gitBlobId(part);
    if (!uploaded.has(sha)) {
      const blob = await gitRequest(session, "/git/blobs", {
        content: encodeBase64(part),
        encoding: "base64",
      });
      if (blob.sha !== sha)
        throw Error("GitHub could not verify a ledger part.");
      uploaded.add(sha);
    }
    parts.set(sha, part);
    tree.push({
      path: partName(tree.length),
      mode: "100644",
      type: "blob",
      sha,
    });
  }
  const directory = await gitRequest(session, "/git/trees", { tree });
  const index = {
    format: storageFormat,
    tree: directory.sha,
    bytes: bytes.length,
    parts: tree.length,
  };
  const content = JSON.stringify(index);
  const rootUpdate = await gitRequest(session, "/git/trees", {
    base_tree: parent.tree.sha,
    tree: [
      { path: dataPath, mode: "100644", type: "blob", content },
      { path: partsDirectory, mode: "040000", type: "tree", sha: index.tree },
    ],
  });
  const commit = await gitRequest(session, "/git/commits", {
    message: "Save personal ledger",
    tree: rootUpdate.sha,
    parents: [head],
  });
  await gitRequest(
    session,
    "/git/refs/heads/" + branchPath,
    { sha: commit.sha, force: false },
    "PATCH",
  );
  session.sha = await gitBlobId(new TextEncoder().encode(content));
  session.index = index;
  return parts;
}
async function pushBook(session, book) {
  const repo = await assertPrivate(session);
  const bytes = new TextEncoder().encode(JSON.stringify(checkBook(book)));
  let parts;
  if (bytes.length > partBytes || session.index) {
    parts = await pushSegmented(session, repo.default_branch, bytes);
  } else {
    const body = {
      message: "Save personal ledger",
      content: encodeBase64(bytes),
    };
    if (session.sha) body.sha = session.sha;
    const result = await gitRequest(
      session,
      "/contents/" + dataPath,
      body,
      "PUT",
    );
    session.sha = result.content.sha;
  }
  session.cache = { sha: session.sha, index: session.index, book, parts };
}
