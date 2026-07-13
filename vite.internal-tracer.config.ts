import { resolve } from "node:path";
import { defineConfig, type Plugin } from "vite";
import { internalMoveTracerArtifact } from "./src/internalTracer/internalMoveTracerArtifact";

function emitInternalTracerManifest(): Plugin {
  return {
    name: "tabfolio-internal-tracer-manifest",
    apply: "build",
    generateBundle() {
      this.emitFile({
        type: "asset",
        fileName: "manifest.json",
        source: `${JSON.stringify(internalMoveTracerArtifact.manifest, null, 2)}\n`
      });
    }
  };
}

export default defineConfig({
  base: "./",
  publicDir: false,
  plugins: [emitInternalTracerManifest()],
  build: {
    outDir: internalMoveTracerArtifact.outputDirectory,
    emptyOutDir: true,
    rollupOptions: {
      input: {
        background: resolve(__dirname, internalMoveTracerArtifact.entries.background),
        workspace: resolve(__dirname, internalMoveTracerArtifact.entries.workspace)
      },
      output: {
        entryFileNames: "assets/[name].js",
        chunkFileNames: "assets/[name].js",
        assetFileNames: "assets/[name][extname]"
      }
    }
  }
});
