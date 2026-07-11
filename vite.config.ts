import { posix, resolve } from "node:path";
import { rollup, type OutputChunk } from "rollup";
import { defineConfig, type Plugin } from "vite";

function isolateContentScript(): Plugin {
  return {
    name: "tabfolio-isolate-content-script",
    apply: "build",
    enforce: "post",
    async generateBundle(_options, bundle) {
      const chunks = new Map(
        Object.values(bundle)
          .filter((output): output is OutputChunk => output.type === "chunk")
          .map((chunk) => [chunk.fileName, chunk])
      );
      const content = [...chunks.values()].find((chunk) => chunk.name === "content");
      if (!content) this.error("Content entry chunk was not generated");

      const isolatedBundle = await rollup({
        input: content.fileName,
        plugins: [
          {
            name: "tabfolio-content-output-loader",
            resolveId(source, importer) {
              if (!importer) return chunks.has(source) ? source : null;
              if (!source.startsWith(".")) return null;
              const resolved = posix.normalize(posix.join(posix.dirname(importer), source));
              return chunks.has(resolved) ? resolved : null;
            },
            load(id) {
              return chunks.get(id)?.code ?? null;
            }
          }
        ]
      });

      try {
        const isolatedOutput = await isolatedBundle.generate({
          format: "iife",
          inlineDynamicImports: true,
          sourcemap: false
        });
        const isolatedContent = isolatedOutput.output.find(
          (output): output is OutputChunk => output.type === "chunk" && output.isEntry
        );
        if (!isolatedContent) this.error("Isolated content entry chunk was not generated");

        content.code = isolatedContent.code;
        content.map = null;
        content.imports = [];
        content.dynamicImports = [];
      } finally {
        await isolatedBundle.close();
      }
    }
  };
}

export default defineConfig({
  plugins: [isolateContentScript()],
  build: {
    emptyOutDir: true,
    rollupOptions: {
      input: {
        content: resolve(__dirname, "src/floating/content.ts"),
        background: resolve(__dirname, "src/background/service-worker.ts")
      },
      output: {
        entryFileNames: "assets/[name].js",
        chunkFileNames: "assets/[name].js",
        assetFileNames: "assets/[name][extname]"
      }
    }
  }
});
