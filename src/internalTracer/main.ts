import "./styles.css";
import {
  createChromiumBackgroundBookmarkPort,
  type ChromiumBackgroundBookmarkRuntime
} from "../extension/backgroundBookmarkPort";
import { createFloatingBookmarkWorkspace } from "../floating/floatingBookmarkWorkspace";
import { createInternalMoveTracer } from "./internalMoveTracer";
import { mountInternalMoveTracer } from "./domInternalMoveTracer";

const INTERNAL_TRACER_BUILD = "0.1.0-internal-move-tracer";
const root = document.querySelector<HTMLElement>("#app");

if (!root) {
  throw new Error("Internal Move Tracer root is unavailable");
}

const chromiumRuntime = globalThis.chrome?.runtime;
if (!chromiumRuntime) {
  renderRuntimeUnavailable(root);
} else {
  const runtime = chromiumRuntime as unknown as ChromiumBackgroundBookmarkRuntime;
  const workspace = createFloatingBookmarkWorkspace({
    connect: () => createChromiumBackgroundBookmarkPort({
      runtime,
      clientBuild: INTERNAL_TRACER_BUILD
    })
  });
  const tracer = createInternalMoveTracer({ workspace });
  const mounted = mountInternalMoveTracer({ root, tracer });
  window.addEventListener("pagehide", () => mounted.dispose(), { once: true });
}

function renderRuntimeUnavailable(container: HTMLElement): void {
  const shell = document.createElement("div");
  shell.className = "tracer-shell";
  const header = document.createElement("header");
  header.className = "tracer-header";
  const brand = document.createElement("div");
  brand.className = "tracer-brand";
  const product = document.createElement("strong");
  product.className = "tracer-product";
  product.textContent = "TabFolio";
  const edition = document.createElement("span");
  edition.className = "tracer-edition";
  edition.textContent = "Internal Move Tracer";
  brand.append(product, edition);
  header.append(brand);
  const status = document.createElement("p");
  status.className = "runtime-unavailable";
  status.textContent = "Extension runtime unavailable";
  shell.append(header, status);
  container.replaceChildren(shell);
}
