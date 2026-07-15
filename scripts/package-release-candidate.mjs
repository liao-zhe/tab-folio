import { createHash } from "node:crypto";
import { existsSync } from "node:fs";
import { mkdir, readdir, readFile, writeFile } from "node:fs/promises";
import { dirname, join, relative, sep } from "node:path";
import { pathToFileURL } from "node:url";

export const RELEASE_CANDIDATE_OUTPUT_DIRECTORY = "dist/release-candidate";
export const RELEASE_CANDIDATE_GATE_ORDER = [
  { id: "typecheck", command: "npm run typecheck", phase: "automated" },
  { id: "build:chromium", command: "npm run build:chromium", phase: "automated" },
  { id: "build:firefox", command: "npm run build:firefox", phase: "automated" },
  { id: "architecture-contracts", command: "npm run test:architecture", phase: "automated" },
  { id: "package-and-inspect-candidate", command: "node scripts/package-release-candidate.mjs", phase: "automated" },
  { id: "packaged-smoke:chromium", command: "disposable-profile smoke against tabfolio-<version>-chromium.zip", phase: "manual-disposable-profile" },
  { id: "packaged-smoke:firefox", command: "disposable-profile smoke against tabfolio-<version>-firefox.zip", phase: "manual-disposable-profile" },
  { id: "popup-visual-regression", command: "visual review against exact packaged candidates", phase: "manual-disposable-profile" },
  { id: "popup-accessibility", command: "accessibility review against exact packaged candidates", phase: "manual-disposable-profile" },
  { id: "final-release-smoke", command: "final smoke against exact zip checksums before store upload", phase: "manual-disposable-profile" }
];

export const RELEASE_SMOKE_SCENARIOS = [
  "open-or-focus extension-origin workspace",
  "hydrate native bookmark snapshot",
  "create a category folder",
  "move a bookmark into a category",
  "reorder siblings",
  "apply a small import preview",
  "reconnect runtime port after workspace reload",
  "read and write versioned storage capabilities",
  "request optional Provider host permission",
  "preview and download local support export"
];

export const DEFAULT_RELEASE_ARTIFACTS = [
  { family: "chromium", root: "dist/chromium", minimumVersion: "102" },
  { family: "firefox", root: "dist/firefox", minimumVersion: "115.0" }
];

const fixedDosTime = 0;
const fixedDosDate = (1 << 5) | 1;

export async function createReleaseCandidate({
  packageJsonPath = "package.json",
  outputDirectory = RELEASE_CANDIDATE_OUTPUT_DIRECTORY,
  artifacts = DEFAULT_RELEASE_ARTIFACTS,
  now = () => new Date()
} = {}) {
  const packageJson = JSON.parse(await readFile(packageJsonPath, "utf8"));
  const version = packageJson.version;
  if (typeof version !== "string" || version.length === 0) {
    throw new Error("package.json version is required for release packaging");
  }

  await mkdir(outputDirectory, { recursive: true });
  const packages = [];
  for (const artifact of artifacts) {
    await inspectArtifactDirectory(artifact);
    const packageName = `tabfolio-${version}-${artifact.family}.zip`;
    const packagePath = join(outputDirectory, packageName);
    const sourceEntries = await collectPackageEntries(artifact.root);
    const zip = await createZip(sourceEntries);
    const packageInspection = inspectZipPackage(zip, artifact, sourceEntries.map((entry) => entry.name));
    await writeFile(packagePath, zip);
    const sha256 = sha256Hex(zip);
    await writeFile(`${packagePath}.sha256`, `${sha256}  ${packageName}\n`, "utf8");
    packages.push({
      family: artifact.family,
      packageName,
      packagePath: normalizePath(packagePath),
      sha256,
      sourceDirectory: normalizePath(artifact.root),
      fileCount: packageInspection.files.length,
      files: packageInspection.files,
      manifest: packageInspection.manifest,
      buildMetadata: packageInspection.buildMetadata
    });
  }

  const checksumsText = packages
    .map((candidate) => `${candidate.sha256}  ${candidate.packageName}`)
    .join("\n") + "\n";
  await writeFile(join(outputDirectory, "checksums.txt"), checksumsText, "utf8");

  const evidence = createReleaseEvidence({
    version,
    generatedAt: now().toISOString(),
    packages
  });
  await writeFile(
    join(outputDirectory, `tabfolio-${version}-release-evidence.json`),
    `${JSON.stringify(evidence, null, 2)}\n`,
    "utf8"
  );
  await writeFile(
    join(outputDirectory, `tabfolio-${version}-release-notes.md`),
    releaseNotesMarkdown(evidence),
    "utf8"
  );

  return evidence;
}

export async function inspectArtifactDirectory(artifact) {
  for (const required of requiredArtifactFiles(artifact.root)) {
    if (!existsSync(required)) throw new Error(`Missing release artifact file: ${required}`);
  }
  const manifest = JSON.parse(await readFile(join(artifact.root, "manifest.json"), "utf8"));
  const buildMetadata = JSON.parse(await readFile(join(artifact.root, "assets/build-metadata.json"), "utf8"));
  return inspectManifestAndMetadata(artifact, manifest, buildMetadata);
}

export function inspectZipPackage(zip, artifact, expectedFileNames) {
  const entries = readZipEntries(zip);
  const files = [...entries.keys()].sort((left, right) => left.localeCompare(right));
  const expected = [...expectedFileNames].sort((left, right) => left.localeCompare(right));
  if (JSON.stringify(files) !== JSON.stringify(expected)) {
    throw new Error(`${artifact.family} package entries differ from inspected artifact directory`);
  }
  for (const required of [
    "manifest.json",
    "floating.html",
    "assets/background.js",
    "assets/workspace.js",
    "assets/workspace.css",
    "assets/build-metadata.json"
  ]) {
    if (!entries.has(required)) throw new Error(`${artifact.family} package missing ${required}`);
  }
  for (const forbidden of ["assets/content.js", "assets/content.css"]) {
    if (entries.has(forbidden)) throw new Error(`${artifact.family} package contains legacy host-page surface ${forbidden}`);
  }
  const manifest = JSON.parse(entries.get("manifest.json").toString("utf8"));
  const buildMetadata = JSON.parse(entries.get("assets/build-metadata.json").toString("utf8"));
  return {
    files,
    activeSurfaces: ["extension-origin-workspace"],
    legacySurfaceEntries: [],
    ...inspectManifestAndMetadata(artifact, manifest, buildMetadata)
  };
}

function inspectManifestAndMetadata(artifact, manifest, buildMetadata) {
  if (manifest.manifest_version !== 3) throw new Error(`${artifact.family} manifest must be MV3`);
  expectArrayEqual(manifest.permissions ?? [], ["activeTab", "bookmarks", "storage", "permissions"], `${artifact.family} permissions`);
  expectArrayEqual(manifest.optional_host_permissions ?? [], ["https://*/*", "http://*/*"], `${artifact.family} optional host permissions`);
  if ("host_permissions" in manifest) throw new Error(`${artifact.family} package must not grant host_permissions`);
  if ("content_scripts" in manifest) throw new Error(`${artifact.family} package must not declare content_scripts`);
  for (const forbiddenKey of ["externally_connectable", "oauth2", "key"]) {
    if (forbiddenKey in manifest) throw new Error(`${artifact.family} forbidden manifest key present: ${forbiddenKey}`);
  }
  for (const forbidden of ["tabs", "scripting", "cookies", "history", "webRequest", "diagnostics", "identity", "management", "<all_urls>"]) {
    for (const field of ["permissions", "optional_permissions", "optional_host_permissions"]) {
      if ((manifest[field] ?? []).includes(forbidden)) throw new Error(`${artifact.family} forbidden ${field} entry present: ${forbidden}`);
    }
  }
  if (buildMetadata.kind !== "tabfolio-build-metadata") throw new Error(`${artifact.family} build metadata kind changed`);
  if (buildMetadata.runtimeProtocolMajor !== 2) throw new Error(`${artifact.family} runtime protocol major changed`);
  if (buildMetadata.browserFamily !== artifact.family) {
    throw new Error(`${artifact.family} build metadata mismatch: ${buildMetadata.browserFamily}`);
  }
  if (buildMetadata.minimumBrowserVersion !== artifact.minimumVersion) {
    throw new Error(`${artifact.family} minimum version mismatch: ${buildMetadata.minimumBrowserVersion}`);
  }
  if (artifact.family === "chromium") {
    if (manifest.minimum_chrome_version !== "102") throw new Error("Chromium minimum_chrome_version must be 102");
    if (manifest.background?.service_worker !== "assets/background.js") throw new Error("Chromium must use service_worker background");
    if (manifest.background?.type !== "module") throw new Error("Chromium background must be an MV3 module");
    if ("scripts" in (manifest.background ?? {})) throw new Error("Chromium package must not contain Firefox background scripts form");
  } else {
    if (manifest.browser_specific_settings?.gecko?.strict_min_version !== "115.0") throw new Error("Firefox strict_min_version must be 115.0");
    if (JSON.stringify(manifest.background?.scripts ?? []) !== JSON.stringify(["assets/background.js"])) {
      throw new Error("Firefox must use background.scripts");
    }
    if (manifest.background?.type !== "module") throw new Error("Firefox background must be an MV3 module");
    if ("service_worker" in (manifest.background ?? {})) throw new Error("Firefox package must not contain Chromium service_worker form");
    if ("minimum_chrome_version" in manifest) throw new Error("Firefox package must not declare minimum_chrome_version");
  }
  return {
    manifest: {
      version: manifest.version,
      permissions: manifest.permissions ?? [],
      optionalHostPermissions: manifest.optional_host_permissions ?? [],
      background: manifest.background,
      minimumChromeVersion: manifest.minimum_chrome_version,
      firefoxStrictMinVersion: manifest.browser_specific_settings?.gecko?.strict_min_version
    },
    buildMetadata
  };
}

function expectArrayEqual(actual, expected, label) {
  if (JSON.stringify(actual) !== JSON.stringify(expected)) {
    throw new Error(`${label} changed: ${JSON.stringify(actual)}`);
  }
}

function requiredArtifactFiles(root) {
  return [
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
  ].map((path) => join(root, path));
}

export async function collectPackageEntries(root) {
  const files = [];
  async function visit(directory) {
    const entries = await readdir(directory, { withFileTypes: true });
    for (const entry of entries) {
      const path = join(directory, entry.name);
      if (entry.isDirectory()) {
        await visit(path);
      } else if (entry.isFile()) {
        files.push(path);
      }
    }
  }
  await visit(root);
  return Promise.all(files
    .map((path) => ({ path, name: normalizePath(relative(root, path)) }))
    .sort((left, right) => left.name.localeCompare(right.name))
    .map(async (entry) => ({ name: entry.name, data: await readFile(entry.path) })));
}

export async function createZip(entries) {
  const localParts = [];
  const centralParts = [];
  let offset = 0;
  for (const entry of entries) {
    const name = Buffer.from(entry.name, "utf8");
    const data = Buffer.from(entry.data);
    const crc = crc32(data);
    const localHeader = Buffer.alloc(30);
    localHeader.writeUInt32LE(0x04034b50, 0);
    localHeader.writeUInt16LE(20, 4);
    localHeader.writeUInt16LE(0, 6);
    localHeader.writeUInt16LE(0, 8);
    localHeader.writeUInt16LE(fixedDosTime, 10);
    localHeader.writeUInt16LE(fixedDosDate, 12);
    localHeader.writeUInt32LE(crc, 14);
    localHeader.writeUInt32LE(data.length, 18);
    localHeader.writeUInt32LE(data.length, 22);
    localHeader.writeUInt16LE(name.length, 26);
    localHeader.writeUInt16LE(0, 28);
    localParts.push(localHeader, name, data);

    const centralHeader = Buffer.alloc(46);
    centralHeader.writeUInt32LE(0x02014b50, 0);
    centralHeader.writeUInt16LE(20, 4);
    centralHeader.writeUInt16LE(20, 6);
    centralHeader.writeUInt16LE(0, 8);
    centralHeader.writeUInt16LE(0, 10);
    centralHeader.writeUInt16LE(fixedDosTime, 12);
    centralHeader.writeUInt16LE(fixedDosDate, 14);
    centralHeader.writeUInt32LE(crc, 16);
    centralHeader.writeUInt32LE(data.length, 20);
    centralHeader.writeUInt32LE(data.length, 24);
    centralHeader.writeUInt16LE(name.length, 28);
    centralHeader.writeUInt16LE(0, 30);
    centralHeader.writeUInt16LE(0, 32);
    centralHeader.writeUInt16LE(0, 34);
    centralHeader.writeUInt16LE(0, 36);
    centralHeader.writeUInt32LE(0, 38);
    centralHeader.writeUInt32LE(offset, 42);
    centralParts.push(centralHeader, name);
    offset += localHeader.length + name.length + data.length;
  }

  const centralDirectory = Buffer.concat(centralParts);
  const end = Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50, 0);
  end.writeUInt16LE(0, 4);
  end.writeUInt16LE(0, 6);
  end.writeUInt16LE(entries.length, 8);
  end.writeUInt16LE(entries.length, 10);
  end.writeUInt32LE(centralDirectory.length, 12);
  end.writeUInt32LE(offset, 16);
  end.writeUInt16LE(0, 20);
  return Buffer.concat([...localParts, centralDirectory, end]);
}

function readZipEntries(zip) {
  if (zip.readUInt32LE(zip.length - 22) !== 0x06054b50) {
    throw new Error("Release package zip has no supported end-of-central-directory record");
  }
  const entryCount = zip.readUInt16LE(zip.length - 12);
  const centralOffset = zip.readUInt32LE(zip.length - 6);
  const entries = new Map();
  let cursor = centralOffset;
  for (let index = 0; index < entryCount; index += 1) {
    if (zip.readUInt32LE(cursor) !== 0x02014b50) throw new Error("Release package central directory is malformed");
    const method = zip.readUInt16LE(cursor + 10);
    if (method !== 0) throw new Error("Release package contains unsupported compressed entries");
    const crc = zip.readUInt32LE(cursor + 16);
    const size = zip.readUInt32LE(cursor + 24);
    const nameLength = zip.readUInt16LE(cursor + 28);
    const extraLength = zip.readUInt16LE(cursor + 30);
    const commentLength = zip.readUInt16LE(cursor + 32);
    const localOffset = zip.readUInt32LE(cursor + 42);
    const name = zip.subarray(cursor + 46, cursor + 46 + nameLength).toString("utf8");
    const localNameLength = zip.readUInt16LE(localOffset + 26);
    const localExtraLength = zip.readUInt16LE(localOffset + 28);
    const dataStart = localOffset + 30 + localNameLength + localExtraLength;
    const data = zip.subarray(dataStart, dataStart + size);
    if (crc32(data) !== crc) throw new Error(`Release package CRC mismatch for ${name}`);
    entries.set(name, Buffer.from(data));
    cursor += 46 + nameLength + extraLength + commentLength;
  }
  return entries;
}

export function createReleaseEvidence({ version, generatedAt, packages }) {
  return {
    kind: "tabfolio-release-candidate-evidence",
    version,
    generatedAt,
    coordinatedRelease: true,
    unsupportedBrowsers: ["Safari", "Chrome < 102", "Firefox < 115.0"],
    minimumVersions: {
      chromium: "Chrome 102",
      firefox: "Firefox 115.0"
    },
    irreversibleSchemaTransitions: [
      "Versioned preferences repository v1",
      "Category metadata repository v1 keyed by native Category Folder id",
      "Provider configuration repository v1",
      "Migration ledger repository v1",
      "Recovery record schema v1"
    ],
    forwardFixPolicy: "Stop rollout and ship a higher-version forward fix; do not restore legacy executors, reverse dual-write, downgrade schemas, or publish only one browser family.",
    singleArchitectureProofs: [
      "tests/architecture/contracts/production-bookmark-operation-dispatcher.contract.test.ts",
      "tests/architecture/contracts/bookmark-operation-dispatcher.contract.test.ts",
      "tests/architecture/contracts/authorized-runtime-port-server.contract.test.ts",
      "tests/architecture/contracts/background-bookmark-port.contract.test.ts",
      "tests/architecture/contracts/storage-coordinator.contract.test.ts",
      "tests/architecture/contracts/support-diagnostics.contract.test.ts",
      "scripts/package-release-candidate.mjs exact zip manifest and entry inspection"
    ],
    orderedGates: RELEASE_CANDIDATE_GATE_ORDER.map((gate) => ({
      ...gate,
      status: gate.phase === "automated" ? "passed-by-release-candidate-command" : "required-against-exact-package-before-store-upload"
    })),
    disposableProfileSmokeScenarios: RELEASE_SMOKE_SCENARIOS,
    packages
  };
}

export function releaseNotesMarkdown(evidence) {
  const packageLines = evidence.packages
    .map((candidate) => `- ${candidate.family}: \`${candidate.packageName}\` SHA-256 \`${candidate.sha256}\``)
    .join("\n");
  const smokeLines = evidence.disposableProfileSmokeScenarios
    .map((scenario) => `- [ ] ${scenario}`)
    .join("\n");
  return `# TabFolio ${evidence.version} Release Candidate\n\nMinimum versions: Chrome 102, Firefox 115.0. Safari and older browsers are excluded.\n\n## Packages\n\n${packageLines}\n\n## Irreversible schema transitions\n\n${evidence.irreversibleSchemaTransitions.map((item) => `- ${item}`).join("\n")}\n\n## Disposable-profile smoke checklist\n\nRun this checklist independently in Chromium and Firefox against the exact zip checksums above before store upload.\n\n${smokeLines}\n\n## Forward-fix policy\n\n${evidence.forwardFixPolicy}\n`;
}

export function sha256Hex(data) {
  return createHash("sha256").update(data).digest("hex");
}

function crc32(data) {
  let crc = 0xffffffff;
  for (const byte of data) {
    crc = (crc >>> 8) ^ crcTable[(crc ^ byte) & 0xff];
  }
  return (crc ^ 0xffffffff) >>> 0;
}

const crcTable = new Uint32Array(256).map((_, index) => {
  let value = index;
  for (let bit = 0; bit < 8; bit += 1) {
    value = (value & 1) === 1 ? 0xedb88320 ^ (value >>> 1) : value >>> 1;
  }
  return value >>> 0;
});

function normalizePath(path) {
  return path.split(sep).join("/");
}

function isMainModule() {
  return process.argv[1] !== undefined
    && pathToFileURL(process.argv[1]).href === import.meta.url;
}

if (isMainModule()) {
  createReleaseCandidate()
    .then((evidence) => {
      const output = dirname(evidence.packages[0]?.packagePath ?? RELEASE_CANDIDATE_OUTPUT_DIRECTORY);
      console.log(`TabFolio ${evidence.version} release candidate packages written to ${output}`);
      for (const candidate of evidence.packages) {
        console.log(`${candidate.packageName} ${candidate.sha256}`);
      }
    })
    .catch((error) => {
      console.error(error instanceof Error ? error.message : error);
      process.exitCode = 1;
    });
}