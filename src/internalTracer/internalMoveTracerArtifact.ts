export const extensionOriginWorkspaceArtifact = {
  outputDirectory: "dist",
  entries: {
    background: "src/background/internalMoveTracerServiceWorker.ts",
    workspace: "floating.html"
  },
  manifest: {
    manifest_version: 3,
    name: "TabFolio",
    description: "Organize native browser bookmarks with AI-assisted classification.",
    version: "0.1.0",
    default_locale: "en",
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
  },
  staticAssetDirectories: ["public/icons", "public/_locales"]
} as const;

export const internalMoveTracerArtifact = {
  internalOnly: true,
  outputDirectory: "dist-internal-tracer",
  entries: {
    background: "src/background/internalMoveTracerServiceWorker.ts",
    workspace: "floating.html"
  },
  manifest: {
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
  }
} as const;
