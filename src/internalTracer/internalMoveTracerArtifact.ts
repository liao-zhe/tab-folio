import { BACKGROUND_BOOKMARK_PROTOCOL_MAJOR } from "../extension/backgroundBookmarkProtocol";

export type BrowserFamily = "chromium" | "firefox";

export const TABFOLIO_EXTENSION_VERSION = "0.1.0";
export const CHROMIUM_MINIMUM_VERSION = "102";
export const FIREFOX_MINIMUM_VERSION = "115.0";

type BrowserFamilyReleaseSpec = Readonly<{
  minimumBrowserVersion: string;
  manifestOverlay: Record<string, unknown>;
}>;

const browserFamilyReleaseSpecs = {
  chromium: {
    minimumBrowserVersion: CHROMIUM_MINIMUM_VERSION,
    manifestOverlay: {
      minimum_chrome_version: CHROMIUM_MINIMUM_VERSION,
      background: {
        service_worker: "assets/background.js",
        type: "module"
      }
    }
  },
  firefox: {
    minimumBrowserVersion: FIREFOX_MINIMUM_VERSION,
    manifestOverlay: {
      browser_specific_settings: {
        gecko: {
          strict_min_version: FIREFOX_MINIMUM_VERSION
        }
      },
      background: {
        scripts: ["assets/background.js"],
        type: "module"
      }
    }
  }
} as const satisfies Record<BrowserFamily, BrowserFamilyReleaseSpec>;

export type ExtensionOriginWorkspaceArtifact = Readonly<{
  browserFamily: BrowserFamily;
  outputDirectory: string;
  entries: Readonly<{
    background: string;
    workspace: string;
  }>;
  manifest: Record<string, unknown>;
  buildMetadata: Readonly<{
    kind: "tabfolio-build-metadata";
    browserFamily: BrowserFamily;
    extensionVersion: typeof TABFOLIO_EXTENSION_VERSION;
    runtimeProtocolMajor: typeof BACKGROUND_BOOKMARK_PROTOCOL_MAJOR;
    buildId: string;
    minimumBrowserVersion: string;
  }>;
  staticAssetDirectories: readonly string[];
}>;

export const extensionOriginWorkspaceArtifact = createExtensionOriginWorkspaceArtifact({
  browserFamily: "chromium",
  outputDirectory: "dist"
});

export const extensionOriginWorkspaceBrowserArtifacts = {
  chromium: createExtensionOriginWorkspaceArtifact({
    browserFamily: "chromium",
    outputDirectory: "dist/chromium"
  }),
  firefox: createExtensionOriginWorkspaceArtifact({
    browserFamily: "firefox",
    outputDirectory: "dist/firefox"
  })
} as const satisfies Record<BrowserFamily, ExtensionOriginWorkspaceArtifact>;

export const internalMoveTracerArtifact = {
  internalOnly: true,
  outputDirectory: "dist-internal-tracer",
  entries: {
    background: "src/background/internalMoveTracerServiceWorker.ts",
    workspace: "internal-tracer.html"
  },
  manifest: {
    manifest_version: 3,
    name: "TabFolio Internal Move Tracer",
    description: "Internal extension-origin tracer for the Port and Workspace migration.",
    version: TABFOLIO_EXTENSION_VERSION,
    permissions: ["activeTab", "bookmarks", "storage", "permissions"],
    optional_host_permissions: ["https://*/*", "http://*/*"],
    action: {
      default_title: "TabFolio Internal Move Tracer"
    },
    background: {
      service_worker: "assets/background.js",
      type: "module"
    }
  }
} as const;

function createExtensionOriginWorkspaceArtifact(input: Readonly<{
  browserFamily: BrowserFamily;
  outputDirectory: string;
}>): ExtensionOriginWorkspaceArtifact {
  const releaseSpec = browserFamilyReleaseSpecs[input.browserFamily];
  return {
    browserFamily: input.browserFamily,
    outputDirectory: input.outputDirectory,
    entries: {
      background: "src/background/internalMoveTracerServiceWorker.ts",
      workspace: "floating.html"
    },
    manifest: manifestFor(input.browserFamily),
    buildMetadata: {
      kind: "tabfolio-build-metadata",
      browserFamily: input.browserFamily,
      extensionVersion: TABFOLIO_EXTENSION_VERSION,
      runtimeProtocolMajor: BACKGROUND_BOOKMARK_PROTOCOL_MAJOR,
      buildId: `tabfolio-${TABFOLIO_EXTENSION_VERSION}-${input.browserFamily}`,
      minimumBrowserVersion: releaseSpec.minimumBrowserVersion
    },
    staticAssetDirectories: ["public/icons", "public/_locales"]
  };
}

function manifestFor(browserFamily: BrowserFamily): Record<string, unknown> {
  const base = {
    manifest_version: 3,
    name: "TabFolio",
    description: "Organize native browser bookmarks with AI-assisted classification.",
    version: TABFOLIO_EXTENSION_VERSION,
    default_locale: "en",
    permissions: ["activeTab", "bookmarks", "storage", "permissions"],
    optional_host_permissions: ["https://*/*", "http://*/*"],
    action: {
      default_title: "TabFolio"
    },
    icons: {
      "16": "icons/icon-16.svg",
      "32": "icons/icon-32.svg",
      "48": "icons/icon-48.svg",
      "128": "icons/icon-128.svg"
    }
  };

  return {
    ...base,
    ...browserFamilyReleaseSpecs[browserFamily].manifestOverlay
  };
}