import { readFile, writeFile } from "node:fs/promises";
const here = (path) => new URL(path, import.meta.url);
const read = (name) => readFile(here("src/" + name), "utf8");
const files = [
  "vendor/qrcode.js",
  "model.js",
  "import.js",
  "merge.js",
  "sync.js",
  "pair.js",
  "storage.js",
  "app.js",
];
const scripts = (await Promise.all(files.map(read))).join("\n");
const styles = await read("style.css");
const edge = await readFile(here("src/glass-edge.png"));
const page = (await read("shell.html"))
  .replace(
    'href="glass-edge.png"',
    () => 'href="data:image/png;base64,' + edge.toString("base64") + '"',
  )
  .replace("/* STYLES */", () => styles)
  .replace("/* APP */", () => scripts);
await writeFile(here("index.html"), page);
