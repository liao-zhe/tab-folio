import { existsSync, readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";
import type { UserConfig } from "vite";
import viteConfig from "../../../vite.config";
import {
  extensionOriginWorkspaceArtifact,
  internalMoveTracerArtifact
} from "../../../src/internalTracer/internalMoveTracerArtifact";

function normalized(path: string): string {
  return path.replace(/\\/g, "/");
}

function productionInput(): Record<string, string> {
  const config = viteConfig as UserConfig;
  const input = config.build?.rollupOptions?.input;
  if (!input || typeof input === "string" || Array.isArray(input)) {
    throw new Error("Production rollup input is not a named entry map");
  }
  return input as Record<string, string>;
}

describe("Extension-origin Workspace production artifact", () => {
  it("promotes the extension-origin Workspace to the production package", () => {
    expect(extensionOriginWorkspaceArtifact.outputDirectory).toBe("dist");
    expect(extensionOriginWorkspaceArtifact.entries).toEqual({
      background: "src/background/internalMoveTracerServiceWorker.ts",
      workspace: "floating.html"
    });
    expect(extensionOriginWorkspaceArtifact.manifest).toEqual({
      manifest_version: 3,
      name: "TabFolio",
      description: "Organize native browser bookmarks with AI-assisted classification.",
      version: "0.1.0",
      default_locale: "en",
      minimum_chrome_version: "102",
      permissions: ["activeTab", "bookmarks", "storage", "permissions"],
      optional_host_permissions: ["https://*/*", "http://*/*"],
      action: {
        default_title: "TabFolio"
      },
      background: {
        service_worker: "assets/background.js",
        type: "module"
      },
      icons: {
        "16": "icons/icon-16.svg",
        "32": "icons/icon-32.svg",
        "48": "icons/icon-48.svg",
        "128": "icons/icon-128.svg"
      }
    });
    expect(extensionOriginWorkspaceArtifact.manifest).not.toHaveProperty("content_scripts");
    expect(extensionOriginWorkspaceArtifact.buildMetadata).toMatchObject({
      kind: "tabfolio-build-metadata",
      browserFamily: "chromium",
      extensionVersion: "0.1.0",
      runtimeProtocolMajor: 2,
      minimumBrowserVersion: "102"
    });
    expect(extensionOriginWorkspaceArtifact.manifest.permissions).toEqual(["activeTab", "bookmarks", "storage", "permissions"]);
  });

  it("builds only the background worker and extension-origin Workspace entries", () => {
    const config = viteConfig as UserConfig;
    const input = productionInput();

    expect(config.base).toBe("./");
    expect(config.publicDir).toBe(false);
    expect(config.build?.outDir).toBe("dist");
    expect(Object.keys(input).sort()).toEqual(["background", "workspace"]);
    expect(normalized(input.background)).toMatch(/src\/background\/internalMoveTracerServiceWorker\.ts$/);
    expect(normalized(input.workspace)).toMatch(/floating\.html$/);
    expect(input).not.toHaveProperty("content");
  });

  it("uses the product Workspace page for production and keeps the tracer on its internal page", () => {
    expect(readFileSync(resolve(process.cwd(), "floating.html"), "utf8")).toContain("/src/floating/productWorkspacePage.ts");
    expect(readFileSync(resolve(process.cwd(), "floating.html"), "utf8")).not.toContain("/src/internalTracer/main.ts");
    expect(readFileSync(resolve(process.cwd(), "internal-tracer.html"), "utf8")).toContain("/src/internalTracer/main.ts");
  });
  it("removes the legacy host-page injection surface and styling assets", () => {
    const removedPaths = [
      "src/background/service-worker.ts",
      "src/floating/content.ts",
      "public/assets/content.css",
      "scripts/verify-content-reinject.mjs",
      "scripts/verify-export-html.mjs",
      "scripts/verify-floating-scroll-layout.mjs",
      "scripts/verify-compact-row-layout.mjs",
      "scripts/verify-ui-cleanup.mjs"
    ];

    expect(removedPaths.map((path) => [path, existsSync(resolve(process.cwd(), path))])).toEqual(
      removedPaths.map((path) => [path, false])
    );
  });
});

describe("Internal Move Tracer artifact", () => {
  it("keeps the pre-cutover internal artifact separate from production", () => {
    expect(internalMoveTracerArtifact.internalOnly).toBe(true);
    expect(internalMoveTracerArtifact.outputDirectory).toBe("dist-internal-tracer");
    expect(internalMoveTracerArtifact.entries).toEqual({
      background: "src/background/internalMoveTracerServiceWorker.ts",
      workspace: "internal-tracer.html"
    });
    expect(internalMoveTracerArtifact.manifest).toEqual({
      manifest_version: 3,
      name: "TabFolio Internal Move Tracer",
      description: "Internal extension-origin tracer for the Port and Workspace migration.",
      version: "0.1.0",
      permissions: ["activeTab", "bookmarks", "storage", "permissions"],
      optional_host_permissions: ["https://*/*", "http://*/*"],
      action: {
        default_title: "TabFolio Internal Move Tracer"
      },
      background: {
        service_worker: "assets/background.js",
        type: "module"
      }
    });
    expect(internalMoveTracerArtifact.manifest).not.toHaveProperty("content_scripts");
    expect(internalMoveTracerArtifact.manifest.permissions).toEqual(["activeTab", "bookmarks", "storage", "permissions"]);
  });
});
