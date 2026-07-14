import { extensionOriginWorkspaceBrowserArtifacts } from "./src/internalTracer/internalMoveTracerArtifact";
import { createExtensionOriginWorkspaceViteConfig } from "./vite.config";

export default createExtensionOriginWorkspaceViteConfig(
  extensionOriginWorkspaceBrowserArtifacts.chromium
);
