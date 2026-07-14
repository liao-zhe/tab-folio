import { readdir, readFile } from "node:fs/promises";
import { join, relative, resolve, sep } from "node:path";
import { defineConfig, type Plugin } from "vite";
import { extensionOriginWorkspaceArtifact } from "./src/internalTracer/internalMoveTracerArtifact";

function emitExtensionOriginWorkspaceArtifact(): Plugin {
  return {
    name: "tabfolio-extension-origin-workspace-artifact",
    apply: "build",
    async generateBundle() {
      this.emitFile({
        type: "asset",
        fileName: "manifest.json",
        source: `${JSON.stringify(extensionOriginWorkspaceArtifact.manifest, null, 2)}\n`
      });

      for (const directory of extensionOriginWorkspaceArtifact.staticAssetDirectories) {
        const sourceDirectory = resolve(__dirname, directory);
        await emitDirectory.call(this, sourceDirectory, directory.replace(/^public\//, ""));
      }
    }
  };
}

async function emitDirectory(
  this: Readonly<{
    emitFile(file: Readonly<{
      type: "asset";
      fileName: string;
      source: string | Uint8Array;
    }>): string;
  }>,
  sourceDirectory: string,
  outputDirectory: string
): Promise<void> {
  const entries = await readdir(sourceDirectory, { withFileTypes: true });
  for (const entry of entries) {
    const sourcePath = join(sourceDirectory, entry.name);
    const outputPath = join(outputDirectory, relative(sourceDirectory, sourcePath))
      .split(sep)
      .join("/");
    if (entry.isDirectory()) {
      await emitDirectory.call(this, sourcePath, outputPath);
      continue;
    }
    if (entry.isFile()) {
      this.emitFile({
        type: "asset",
        fileName: outputPath,
        source: await readFile(sourcePath)
      });
    }
  }
}

export default defineConfig({
  base: "./",
  publicDir: false,
  plugins: [emitExtensionOriginWorkspaceArtifact()],
  build: {
    outDir: extensionOriginWorkspaceArtifact.outputDirectory,
    emptyOutDir: true,
    rollupOptions: {
      input: {
        background: resolve(__dirname, extensionOriginWorkspaceArtifact.entries.background),
        workspace: resolve(__dirname, extensionOriginWorkspaceArtifact.entries.workspace)
      },
      output: {
        entryFileNames: "assets/[name].js",
        chunkFileNames: "assets/[name].js",
        assetFileNames: "assets/[name][extname]"
      }
    }
  }
});
