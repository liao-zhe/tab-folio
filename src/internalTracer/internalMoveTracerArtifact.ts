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
    permissions: ["bookmarks", "storage"],
    action: {
      default_title: "TabFolio Internal Move Tracer",
      default_popup: "floating.html"
    },
    background: {
      service_worker: "assets/background.js",
      type: "module"
    }
  }
} as const;
