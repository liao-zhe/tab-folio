import { existsSync, readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";

const distRoot = new URL("../dist/", import.meta.url);
const distPath = distRoot.pathname.replace(/^\/(.:\/)/, "$1");

function fail(message) {
  throw new Error(message);
}

function requireFile(relativePath) {
  const url = new URL(relativePath, distRoot);
  if (!existsSync(url)) fail(`Expected production artifact file ${relativePath}`);
  return url;
}

function readText(relativePath) {
  return readFileSync(requireFile(relativePath), "utf8");
}

function collectFiles(directory) {
  const output = [];
  for (const entry of readdirSync(directory, { withFileTypes: true })) {
    const path = join(directory, entry.name);
    if (entry.isDirectory()) {
      output.push(...collectFiles(path));
      continue;
    }
    if (entry.isFile()) output.push(path.replace(/\\/g, "/"));
  }
  return output;
}

const manifest = JSON.parse(readText("manifest.json"));
const permissions = manifest.permissions ?? [];
const expectedPermissions = ["activeTab", "bookmarks", "storage", "permissions"];
if (JSON.stringify(permissions) !== JSON.stringify(expectedPermissions)) {
  fail(`Production permissions changed: ${JSON.stringify(permissions)}`);
}
const optionalHostPermissions = manifest.optional_host_permissions ?? [];
const expectedOptionalHostPermissions = ["https://*/*", "http://*/*"];
if (JSON.stringify(optionalHostPermissions) !== JSON.stringify(expectedOptionalHostPermissions)) {
  fail(`Production optional host permissions changed: ${JSON.stringify(optionalHostPermissions)}`);
}
if ("host_permissions" in manifest) fail("Production manifest must not declare granted host_permissions");
for (const forbidden of ["tabs", "scripting", "<all_urls>"]) {
  if (permissions.includes(forbidden)) fail(`Forbidden production permission present: ${forbidden}`);
}
if ("content_scripts" in manifest) fail("Production manifest must not declare content_scripts");
if (manifest.background?.service_worker !== "assets/background.js") {
  fail("Production background worker must be assets/background.js");
}

for (const required of [
  "assets/background.js",
  "assets/workspace.js",
  "assets/workspace.css",
  "manifest.json",
  "floating.html",
  "icons/icon-16.svg",
  "icons/icon-32.svg",
  "icons/icon-48.svg",
  "icons/icon-128.svg",
  "_locales/en/messages.json",
  "_locales/zh_CN/messages.json"
]) {
  requireFile(required);
}

const files = collectFiles(distPath);
for (const legacyFile of ["/assets/content.js", "/assets/content.css"]) {
  if (files.some((file) => file.endsWith(legacyFile))) {
    fail(`Legacy host-page artifact emitted: ${legacyFile}`);
  }
}

const background = readText("assets/background.js");
for (const legacyToken of [
  "chrome.scripting",
  "executeScript",
  "insertCSS",
  "assets/content.js",
  "assets/content.css",
  "tabfolio:get-bookmark-tree"
]) {
  if (background.includes(legacyToken)) fail(`Legacy runtime token remained in background bundle: ${legacyToken}`);
}

console.log("extension-origin production artifact contains one Workspace surface and no legacy content surface");
