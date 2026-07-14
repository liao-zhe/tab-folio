import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import type { PlatformTreeProjection, SemanticBookmarkNode } from "../../../src/bookmarks/categoryHomeLocator";
import { projectCanonicalTree } from "../../../src/bookmarks/canonicalTree";
import {
  CHROMIUM_MINIMUM_VERSION,
  FIREFOX_MINIMUM_VERSION,
  extensionOriginWorkspaceBrowserArtifacts
} from "../../../src/internalTracer/internalMoveTracerArtifact";
import { createProviderBookmarkSearchRequest } from "../../../src/provider/bookmarkSearchProvider";

describe("S05 AI Search privacy release gates", () => {
  it("declares coordinated Chromium and Firefox release artifacts with structural metadata", () => {
    expect(Object.keys(extensionOriginWorkspaceBrowserArtifacts)).toEqual(["chromium", "firefox"]);

    const chromium = extensionOriginWorkspaceBrowserArtifacts.chromium;
    const firefox = extensionOriginWorkspaceBrowserArtifacts.firefox;

    expect(chromium).toMatchObject({
      browserFamily: "chromium",
      outputDirectory: "dist/chromium",
      buildMetadata: {
        kind: "tabfolio-build-metadata",
        browserFamily: "chromium",
        minimumBrowserVersion: CHROMIUM_MINIMUM_VERSION,
        runtimeProtocolMajor: 2
      }
    });
    expect(chromium.manifest).toMatchObject({
      manifest_version: 3,
      minimum_chrome_version: "102",
      background: { service_worker: "assets/background.js", type: "module" }
    });
    expect(chromium.manifest).not.toHaveProperty("content_scripts");
    expect(chromium.manifest).not.toHaveProperty("host_permissions");

    expect(firefox).toMatchObject({
      browserFamily: "firefox",
      outputDirectory: "dist/firefox",
      buildMetadata: {
        kind: "tabfolio-build-metadata",
        browserFamily: "firefox",
        minimumBrowserVersion: FIREFOX_MINIMUM_VERSION,
        runtimeProtocolMajor: 2
      }
    });
    expect(firefox.manifest).toMatchObject({
      manifest_version: 3,
      browser_specific_settings: { gecko: { strict_min_version: "115.0" } },
      background: { scripts: ["assets/background.js"], type: "module" }
    });
    expect(firefox.manifest).not.toHaveProperty("minimum_chrome_version");
    expect(firefox.manifest).not.toHaveProperty("content_scripts");
    expect(firefox.manifest).not.toHaveProperty("host_permissions");
  });

  it("publishes one ordered AI Search release gate command", () => {
    const packageJson = JSON.parse(readFileSync(
      new URL("../../../package.json", import.meta.url),
      "utf8"
    )) as { scripts: Record<string, string> };

    expect(packageJson.scripts["build:chromium"]).toBe(
      "tsc --noEmit && vite build --config vite.chromium.config.ts"
    );
    expect(packageJson.scripts["build:firefox"]).toBe(
      "tsc --noEmit && vite build --config vite.firefox.config.ts"
    );
    expect(packageJson.scripts["verify:ai-search-release"]?.split(" && ")).toEqual([
      "npm run typecheck",
      "npm run build:chromium",
      "npm run build:firefox",
      "npm run test:architecture",
      "node scripts/verify-ai-search-release-artifacts.mjs"
    ]);
  });

  it("keeps Provider bookmark search requests on the privacy projection even with hostile synthetic facts", () => {
    const tree = projectCanonicalTree(syntheticSnapshotWithPrivateCanaries());

    const request = createProviderBookmarkSearchRequest("model-canary", "api docs", tree);
    const serialized = JSON.stringify(request);
    const user = (request as { messages: readonly { role: string; content: string }[] })
      .messages
      .find((message) => message.role === "user");
    const payload = JSON.parse(user?.content ?? "{}");

    expect(payload.items).toEqual([{
      id: "item-1",
      title: "API Reference",
      url: { origin: "https://docs.example", pathname: "/api" },
      ancestorPath: ["Root", "Category Home", "Engineering"],
      categoryTitle: "Engineering"
    }]);
    for (const forbidden of [
      "native-secret-id",
      "QUERY_SECRET_CANARY",
      "FRAGMENT_SECRET_CANARY",
      "PAGE_BODY_CANARY",
      "COOKIE_CANARY",
      "HISTORY_CANARY",
      "RAW_IMPORT_SOURCE_CANARY",
      "UNPROJECTED_PRIVATE_FIELD_CANARY",
      "AUTHORIZATION_CANARY",
      "sk-provider-secret"
    ]) {
      expect(serialized).not.toContain(forbidden);
    }
  });
});

function syntheticSnapshotWithPrivateCanaries(): PlatformTreeProjection {
  const bookmarkNode = {
    id: "native-secret-id",
    parentId: "cat-engineering",
    title: "API Reference",
    url: "https://docs.example/api?secret=QUERY_SECRET_CANARY#FRAGMENT_SECRET_CANARY",
    kind: "bookmark",
    children: [],
    pageBody: "PAGE_BODY_CANARY",
    cookies: "COOKIE_CANARY",
    history: "HISTORY_CANARY",
    rawImportSource: "RAW_IMPORT_SOURCE_CANARY",
    unprojectedPrivateField: "UNPROJECTED_PRIVATE_FIELD_CANARY",
    authorization: "AUTHORIZATION_CANARY",
    credential: "sk-provider-secret"
  } as SemanticBookmarkNode & Record<string, unknown>;
  const category = folder("cat-engineering", "Engineering", [bookmarkNode], { parentId: "home" });
  const home = folder("home", "Category Home", [category], { rootRole: "category-home", parentId: "root" });
  const root = folder("root", "Root", [home], { rootRole: "root", parentId: undefined });
  return {
    roots: [root],
    categoryHomeIdentity: {
      status: "supported",
      rootId: "root",
      expectedCategoryHomeId: "home",
      categoryHomeRole: "category-home"
    }
  };
}

function folder(
  id: string,
  title: string,
  children: readonly SemanticBookmarkNode[] = [],
  overrides: Partial<SemanticBookmarkNode> = {}
): SemanticBookmarkNode {
  const parentId = overrides.parentId ?? (id === "root" ? undefined : "root");
  return {
    id,
    ...(parentId === undefined ? {} : { parentId }),
    title,
    kind: "folder",
    children: children.map((child, index) => ({ ...child, parentId: id, index })),
    ...overrides
  };
}
