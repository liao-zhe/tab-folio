import { describe, expect, it } from "vitest";
import { internalMoveTracerArtifact } from "../../../src/internalTracer/internalMoveTracerArtifact";

describe("Internal Move Tracer artifact", () => {
  it("builds a separate extension-origin Workspace artifact without the legacy content surface", () => {
    expect(internalMoveTracerArtifact.internalOnly).toBe(true);
    expect(internalMoveTracerArtifact.outputDirectory).toBe("dist-internal-tracer");
    expect(internalMoveTracerArtifact.entries).toEqual({
      background: "src/background/internalMoveTracerServiceWorker.ts",
      workspace: "floating.html"
    });
    expect(internalMoveTracerArtifact.manifest).toEqual({
      manifest_version: 3,
      name: "TabFolio Internal Move Tracer",
      description: "Internal extension-origin tracer for the Port and Workspace migration.",
      version: "0.1.0",
      permissions: ["activeTab", "bookmarks", "storage"],
      action: {
        default_title: "TabFolio Internal Move Tracer"
      },
      background: {
        service_worker: "assets/background.js",
        type: "module"
      }
    });
    expect(internalMoveTracerArtifact.manifest).not.toHaveProperty("content_scripts");
    expect(internalMoveTracerArtifact.manifest.permissions).toEqual(
      expect.arrayContaining(["activeTab", "bookmarks", "storage"])
    );
    expect(internalMoveTracerArtifact.manifest.permissions).not.toEqual(
      expect.arrayContaining(["scripting", "tabs"])
    );
  });
});
