import { readFileSync, readdirSync } from "node:fs";
import { basename, join, relative, resolve } from "node:path";
import { describe, expect, it } from "vitest";

const workspaceRoot = resolve(import.meta.dirname, "../../..");
const sourceRoot = resolve(workspaceRoot, "src");

describe("native bookmark write boundary", () => {
  it("has no independent legacy bookmark executor", () => {
    const forbiddenNames = [
      ["nativeBookmark", "Commands.ts"].join(""),
      ["bookmarkRestore", "Execution.ts"].join("")
    ];
    const files = sourceFiles();

    expect(files.map((file) => basename(file))).not.toEqual(
      expect.arrayContaining(forbiddenNames)
    );
    expect(files.flatMap((file) => {
      const source = readFileSync(file, "utf8");
      return forbiddenNames.some((name) => source.includes(name))
        ? [sourcePath(file)]
        : [];
    })).toEqual([]);
  });

  it("keeps browser bookmark writes in the sole Chromium Native Bookmark Adapter", () => {
    const references = sourceFiles().flatMap((file) => {
      const source = readFileSync(file, "utf8");
      return /\bchrome\.bookmarks\.(?:create|update|move|remove)\b/.test(source)
        ? [sourcePath(file)]
        : [];
    });

    expect(references).toEqual(["background/chromiumNativeBookmarkAdapter.ts"]);
  });

  it("allows native effect invocation only inside the canonical protected execution path", () => {
    const allowed = new Set([
      "background/bookmarkOperationDispatcher.ts",
      "background/bookmarkOperationExecution.ts",
      "background/chromiumNativeBookmarkAdapter.ts",
      "background/protectedNativeBookmarkAdapter.ts"
    ]);
    const bypasses = sourceFiles().flatMap((file) => {
      const source = readFileSync(file, "utf8");
      const invokesNativeEffect = /\b(?:adapter|api|native)\.(?:create|update|move|remove)\s*\(/.test(source);
      const path = sourcePath(file);
      return invokesNativeEffect && !allowed.has(path) ? [path] : [];
    });

    expect(bypasses).toEqual([]);
  });
});

function sourceFiles(): string[] {
  return collectTypeScriptFiles(sourceRoot).sort();
}

function collectTypeScriptFiles(directory: string): string[] {
  return readdirSync(directory, { withFileTypes: true }).flatMap((entry) => {
    const path = join(directory, entry.name);
    if (entry.isDirectory()) return collectTypeScriptFiles(path);
    return entry.isFile() && entry.name.endsWith(".ts") ? [path] : [];
  });
}

function sourcePath(file: string): string {
  return relative(sourceRoot, file).replace(/\\/g, "/");
}
