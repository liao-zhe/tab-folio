import { existsSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

type ReleaseCandidateModule = Readonly<{
  RELEASE_CANDIDATE_GATE_ORDER: readonly Readonly<{ id: string; command: string; phase: string }>[];
  RELEASE_SMOKE_SCENARIOS: readonly string[];
  createReleaseCandidate(input?: Readonly<{
    packageJsonPath?: string;
    outputDirectory?: string;
    artifacts?: readonly Readonly<{ family: string; root: string; minimumVersion: string }>[];
    now?: () => Date;
  }>): Promise<Record<string, any>>;
}>;

async function releaseCandidateModule(): Promise<ReleaseCandidateModule> {
  // @ts-expect-error package-release-candidate.mjs is a Node release script without TS declarations.
  return await import("../../../scripts/package-release-candidate.mjs") as ReleaseCandidateModule;
}

describe("A22 single-architecture dual-browser release candidate", () => {
  it("publishes one ordered release candidate command that validates before packaging", () => {
    const packageJson = JSON.parse(readFileSync(
      new URL("../../../package.json", import.meta.url),
      "utf8"
    )) as { scripts: Record<string, string> };

    expect(packageJson.scripts["release:candidate"]?.split(" && ")).toEqual([
      "npm run typecheck",
      "npm run build:chromium",
      "npm run build:firefox",
      "npm run test:architecture",
      "node scripts/package-release-candidate.mjs"
    ]);
  });

  it("records the exact package gates, smoke coverage, minimums, and forward-fix policy", async () => {
    const release = await releaseCandidateModule();

    expect(release.RELEASE_CANDIDATE_GATE_ORDER.map((gate) => gate.id)).toEqual([
      "typecheck",
      "build:chromium",
      "build:firefox",
      "architecture-contracts",
      "package-and-inspect-candidate",
      "packaged-smoke:chromium",
      "packaged-smoke:firefox",
      "popup-visual-regression",
      "popup-accessibility",
      "final-release-smoke"
    ]);
    expect(release.RELEASE_SMOKE_SCENARIOS).toEqual([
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
    ]);
  });

  it("packages and inspects exact Chromium and Firefox zip candidates with checksums and release evidence", async () => {
    const release = await releaseCandidateModule();
    const root = mkdtempSync(join(tmpdir(), "tabfolio-release-candidate-"));
    const chromiumRoot = join(root, "chromium");
    const firefoxRoot = join(root, "firefox");
    const outputDirectory = join(root, "out");
    writeFixtureArtifact(chromiumRoot, "chromium");
    writeFixtureArtifact(firefoxRoot, "firefox");
    const packageJsonPath = join(root, "package.json");
    writeFileSync(packageJsonPath, JSON.stringify({ version: "0.1.0" }), "utf8");

    const evidence = await release.createReleaseCandidate({
      packageJsonPath,
      outputDirectory,
      artifacts: [
        { family: "chromium", root: chromiumRoot, minimumVersion: "102" },
        { family: "firefox", root: firefoxRoot, minimumVersion: "115.0" }
      ],
      now: () => new Date("2026-07-15T00:00:00.000Z")
    });

    expect(evidence).toMatchObject({
      kind: "tabfolio-release-candidate-evidence",
      version: "0.1.0",
      generatedAt: "2026-07-15T00:00:00.000Z",
      coordinatedRelease: true,
      unsupportedBrowsers: ["Safari", "Chrome < 102", "Firefox < 115.0"],
      minimumVersions: { chromium: "Chrome 102", firefox: "Firefox 115.0" }
    });
    expect(evidence.irreversibleSchemaTransitions).toEqual(expect.arrayContaining([
      "Versioned preferences repository v1",
      "Category metadata repository v1 keyed by native Category Folder id",
      "Provider configuration repository v1",
      "Migration ledger repository v1",
      "Recovery record schema v1"
    ]));
    expect(evidence.forwardFixPolicy).toContain("higher-version forward fix");
    expect(evidence.forwardFixPolicy).toContain("do not restore legacy executors");
    expect(evidence.orderedGates.filter((gate: { phase: string }) => gate.phase === "automated")).toHaveLength(5);
    expect(evidence.orderedGates.filter((gate: { phase: string }) => gate.phase === "manual-disposable-profile")).toHaveLength(5);

    const packages = evidence.packages as Array<{
      family: "chromium" | "firefox";
      packageName: string;
      packagePath: string;
      sha256: string;
      files: string[];
      manifest: { background: unknown; minimumChromeVersion?: string; firefoxStrictMinVersion?: string };
      buildMetadata: { browserFamily: string; minimumBrowserVersion: string };
    }>;
    expect(packages.map((candidate) => candidate.packageName)).toEqual([
      "tabfolio-0.1.0-chromium.zip",
      "tabfolio-0.1.0-firefox.zip"
    ]);
    for (const candidate of packages) {
      expect(candidate.sha256).toMatch(/^[a-f0-9]{64}$/);
      expect(existsSync(candidate.packagePath)).toBe(true);
      expect(existsSync(`${candidate.packagePath}.sha256`)).toBe(true);
      expect(readFileSync(`${candidate.packagePath}.sha256`, "utf8")).toBe(`${candidate.sha256}  ${candidate.packageName}\n`);
      expect(candidate.files).toEqual(expect.arrayContaining([
        "manifest.json",
        "floating.html",
        "assets/background.js",
        "assets/workspace.js",
        "assets/workspace.css",
        "assets/build-metadata.json"
      ]));
      expect(candidate.buildMetadata.browserFamily).toBe(candidate.family);
    }
    expect(packages.find((candidate) => candidate.family === "chromium")?.manifest).toMatchObject({
      background: { service_worker: "assets/background.js", type: "module" },
      minimumChromeVersion: "102"
    });
    expect(packages.find((candidate) => candidate.family === "firefox")?.manifest).toMatchObject({
      background: { scripts: ["assets/background.js"], type: "module" },
      firefoxStrictMinVersion: "115.0"
    });

    const checksums = readFileSync(join(outputDirectory, "checksums.txt"), "utf8");
    expect(checksums).toContain(`${packages[0]!.sha256}  tabfolio-0.1.0-chromium.zip`);
    expect(checksums).toContain(`${packages[1]!.sha256}  tabfolio-0.1.0-firefox.zip`);
    expect(readFileSync(join(outputDirectory, "tabfolio-0.1.0-release-notes.md"), "utf8")).toContain(
      "Run this checklist independently in Chromium and Firefox against the exact zip checksums above"
    );
  });
});

function writeFixtureArtifact(root: string, family: "chromium" | "firefox"): void {
  for (const directory of [
    root,
    join(root, "assets"),
    join(root, "icons"),
    join(root, "_locales", "en"),
    join(root, "_locales", "zh_CN")
  ]) {
    mkdirSync(directory, { recursive: true });
  }
  const version = "0.1.0";
  const browserFields = family === "chromium"
    ? { minimum_chrome_version: "102", background: { service_worker: "assets/background.js", type: "module" } }
    : { browser_specific_settings: { gecko: { strict_min_version: "115.0" } }, background: { scripts: ["assets/background.js"], type: "module" } };
  writeFileSync(join(root, "manifest.json"), `${JSON.stringify({
    manifest_version: 3,
    name: "TabFolio",
    version,
    permissions: ["activeTab", "bookmarks", "storage", "permissions"],
    optional_host_permissions: ["https://*/*", "http://*/*"],
    ...browserFields
  }, null, 2)}\n`, "utf8");
  writeFileSync(join(root, "assets", "build-metadata.json"), `${JSON.stringify({
    kind: "tabfolio-build-metadata",
    browserFamily: family,
    extensionVersion: version,
    runtimeProtocolMajor: 2,
    buildId: `tabfolio-${version}-${family}`,
    minimumBrowserVersion: family === "chromium" ? "102" : "115.0"
  }, null, 2)}\n`, "utf8");
  writeFileSync(join(root, "floating.html"), "<html></html>", "utf8");
  writeFileSync(join(root, "assets", "background.js"), "export {};", "utf8");
  writeFileSync(join(root, "assets", "workspace.js"), "export {};", "utf8");
  writeFileSync(join(root, "assets", "workspace.css"), ":root{}", "utf8");
  for (const size of ["16", "32", "48", "128"]) {
    writeFileSync(join(root, "icons", `icon-${size}.svg`), "<svg />", "utf8");
  }
  writeFileSync(join(root, "_locales", "en", "messages.json"), "{}", "utf8");
  writeFileSync(join(root, "_locales", "zh_CN", "messages.json"), "{}", "utf8");
}