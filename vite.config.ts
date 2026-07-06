import { resolve } from "node:path";
import { defineConfig, type Plugin } from "vite";

function isolateContentScript(): Plugin {
  return {
    name: "tabfolio-isolate-content-script",
    apply: "build",
    enforce: "post",
    renderChunk(code, chunk) {
      if (chunk.name !== "content") return null;

      return {
        code: `(() => {\n${code}\n})();\n`,
        map: null
      };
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