// Access is limited to the private repository the user selects. Each update
// supplies the previously read blob SHA so GitHub rejects stale writes.
const dataPath = "folio-ledger.json";
const syncByteLimit = 950000;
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
async function readShared(session) {
  let file;
  try {
    file = await github(session, "/contents/" + dataPath);
  } catch (e) {
    if (e.status !== 404) throw e;
  }
  if (!file) return null;
  if (!file.content || file.encoding !== "base64")
    throw Error("The remote ledger exceeds the supported file size.");
  session.sha = file.sha;
  const json = new TextDecoder().decode(
    Uint8Array.from(atob(file.content), (c) => c.charCodeAt(0)),
  );
  return checkBook(JSON.parse(json));
}
async function pushBook(session, book) {
  await assertPrivate(session);
  const bytes = new TextEncoder().encode(JSON.stringify(book));
  if (bytes.length > syncByteLimit)
    throw Error(
      "This ledger exceeds the private sync limit. Download a backup.",
    );
  let binary = "";
  for (const b of bytes) binary += String.fromCharCode(b);
  const body = { message: "Save personal ledger", content: btoa(binary) };
  if (session.sha) body.sha = session.sha;
  const result = await github(session, "/contents/" + dataPath, {
    method: "PUT",
    body: JSON.stringify(body),
  });
  session.sha = result.content.sha;
}
