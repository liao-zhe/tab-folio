import { existsSync, readFileSync } from "node:fs";

const artifacts = [
  {
    family: "chromium",
    root: new URL("../dist/chromium/", import.meta.url),
    minimumVersion: "102"
  },
  {
    family: "firefox",
    root: new URL("../dist/firefox/", import.meta.url),
    minimumVersion: "115.0"
  }
];

const expectedPermissions = ["activeTab", "bookmarks", "storage", "permissions"];
const expectedOptionalHostPermissions = ["https://*/*", "http://*/*"];

function fail(message) {
  throw new Error(message);
}

function requireFile(root, relativePath) {
  const url = new URL(relativePath, root);
  if (!existsSync(url)) fail(`Expected ${relativePath} in ${root.pathname}`);
  return url;
}

function readJson(root, relativePath) {
  return JSON.parse(readFileSync(requireFile(root, relativePath), "utf8"));
}

function expectArrayEqual(actual, expected, label) {
  if (JSON.stringify(actual) !== JSON.stringify(expected)) {
    fail(`${label} changed: ${JSON.stringify(actual)}`);
  }
}

for (const artifact of artifacts) {
  const manifest = readJson(artifact.root, "manifest.json");
  const metadata = readJson(artifact.root, "assets/build-metadata.json");

  for (const required of [
    "manifest.json",
    "floating.html",
    "assets/background.js",
    "assets/workspace.js",
    "assets/workspace.css",
    "assets/build-metadata.json",
    "icons/icon-16.svg",
    "icons/icon-32.svg",
    "icons/icon-48.svg",
    "icons/icon-128.svg",
    "_locales/en/messages.json",
    "_locales/zh_CN/messages.json"
  ]) {
    requireFile(artifact.root, required);
  }

  if (manifest.manifest_version !== 3) fail(`${artifact.family} manifest must be MV3`);
  expectArrayEqual(manifest.permissions ?? [], expectedPermissions, `${artifact.family} permissions`);
  expectArrayEqual(
    manifest.optional_host_permissions ?? [],
    expectedOptionalHostPermissions,
    `${artifact.family} optional host permissions`
  );
  if ("host_permissions" in manifest) fail(`${artifact.family} must not grant host_permissions`);
  if ("content_scripts" in manifest) fail(`${artifact.family} must not declare content_scripts`);
  for (const forbidden of ["tabs", "scripting", "cookies", "history", "webRequest", "<all_urls>"]) {
    if ((manifest.permissions ?? []).includes(forbidden)) {
      fail(`${artifact.family} forbidden permission present: ${forbidden}`);
    }
  }

  if (metadata.kind !== "tabfolio-build-metadata") {
    fail(`${artifact.family} build metadata kind changed`);
  }
  if (metadata.browserFamily !== artifact.family) {
    fail(`${artifact.family} build metadata has wrong family: ${metadata.browserFamily}`);
  }
  if (metadata.extensionVersion !== manifest.version) {
    fail(`${artifact.family} metadata version does not match manifest`);
  }
  if (metadata.runtimeProtocolMajor !== 2) {
    fail(`${artifact.family} metadata protocol major changed: ${metadata.runtimeProtocolMajor}`);
  }
  if (metadata.minimumBrowserVersion !== artifact.minimumVersion) {
    fail(`${artifact.family} metadata minimum changed: ${metadata.minimumBrowserVersion}`);
  }

  if (artifact.family === "chromium") {
    if (manifest.minimum_chrome_version !== artifact.minimumVersion) {
      fail("Chromium minimum_chrome_version must be 102");
    }
    if (manifest.background?.service_worker !== "assets/background.js") {
      fail("Chromium must use background.service_worker");
    }
    if (manifest.background?.type !== "module") {
      fail("Chromium background must be module");
    }
    if ("scripts" in (manifest.background ?? {})) {
      fail("Chromium background must not use scripts");
    }
  } else {
    if (manifest.browser_specific_settings?.gecko?.strict_min_version !== artifact.minimumVersion) {
      fail("Firefox strict_min_version must be 115.0");
    }
    if (JSON.stringify(manifest.background?.scripts ?? []) !== JSON.stringify(["assets/background.js"])) {
      fail("Firefox must use background.scripts");
    }
    if (manifest.background?.type !== "module") {
      fail("Firefox background must be module");
    }
    if ("service_worker" in (manifest.background ?? {})) {
      fail("Firefox background must not copy Chromium service_worker");
    }
    if ("minimum_chrome_version" in manifest) {
      fail("Firefox manifest must not declare minimum_chrome_version");
    }
  }
}

console.log("AI Search release artifacts passed Chromium and Firefox structural gates");
