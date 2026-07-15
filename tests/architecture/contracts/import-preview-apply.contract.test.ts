import { describe, expect, it } from "vitest";
import type { BookmarkNode } from "../../../src/shared/types";
import { adaptChromiumBookmarkTree, type ChromiumBookmarkNode } from "../../../src/bookmarks/platformBookmarkAdapters";
import { createChromiumBookmarkTreeFixture } from "../fixtures/bookmark-trees";
import { InMemoryNativeBookmarkAdapter } from "../support/in-memory-native-bookmark-adapter";
import { createRecoveryBackedBookmarkDispatcher } from "../support/recovery-backed-bookmark-dispatcher";
import {
  BACKGROUND_BOOKMARK_CHANNEL,
  BACKGROUND_BOOKMARK_PROTOCOL_MAJOR,
  createBackgroundBookmarkRequestDecoder,
  decodeBackgroundBookmarkHandshake
} from "../../../src/extension/backgroundBookmarkProtocol";

describe("A18 Import Preview apply", () => {
  it("applies the formal Import Preview operation with exactly two full tree reads", async () => {
    const fixture = createChromiumBookmarkTreeFixture();
    const adapter = new InMemoryNativeBookmarkAdapter(fixture.tree);
    const { dispatcher } = createRecoveryBackedBookmarkDispatcher(
      adapter,
      (tree: BookmarkNode[]) =>
        adaptChromiumBookmarkTree(tree as ChromiumBookmarkNode[])
    );

    const outcome = await dispatcher.dispatch({
      type: "apply-import-preview",
      items: [
        {
          previewId: "preview-1",
          title: "MDN",
          url: "https://developer.mozilla.org/",
          destination: { type: "category-folder", folderId: "chromium-development" }
        },
        {
          previewId: "preview-2",
          title: "MDN duplicate",
          url: "https://developer.mozilla.org/#guide",
          destination: { type: "category-folder", folderId: "chromium-development" }
        }
      ]
    });

    expect(outcome).toMatchObject({
      status: "completed",
      report: {
        operation: "apply-import-preview",
        items: [
          { inputIndex: 0, status: "applied", code: "bookmark-created", nativeId: "native-1" },
          { inputIndex: 1, status: "unchanged", code: "bookmark-duplicate", nativeId: "native-1" }
        ]
      }
    });
    expect(adapter.calls).toEqual([
      { operation: "getTree" },
      {
        operation: "create",
        input: {
          parentId: "chromium-development",
          title: "MDN",
          url: "https://developer.mozilla.org/"
        }
      },
      { operation: "getTree" }
    ]);
  });

  it("decodes bounded Runtime Import Preview apply commands", () => {
    const decoder = createBackgroundBookmarkRequestDecoder(acceptedHandshake());

    expect(decoder.decode(requestEnvelope("apply-import-preview", {
      items: [{
        previewId: "import:session:0",
        title: "Docs",
        url: "https://docs.example/path#frag",
        destination: { type: "category-folder", folderId: "cat-docs" }
      }]
    }))).toEqual({
      ok: true,
      value: {
        requestId: "request-1",
        command: {
          type: "apply-import-preview",
          items: [{
            previewId: "import:session:0",
            title: "Docs",
            url: "https://docs.example/path#frag",
            destination: { type: "category-folder", folderId: "cat-docs" }
          }]
        }
      }
    });

    expect(createBackgroundBookmarkRequestDecoder(acceptedHandshake()).decode(requestEnvelope("apply-import-preview", {
      items: Array.from({ length: 1001 }, (_, index) => ({
        previewId: `import:session:${index}`,
        title: "Docs",
        url: `https://docs.example/${index}`,
        destination: { type: "uncategorized" }
      }))
    }))).toEqual({ ok: false, code: "limit-exceeded" });
  });
});

function acceptedHandshake() {
  const result = decodeBackgroundBookmarkHandshake({
    channel: BACKGROUND_BOOKMARK_CHANNEL,
    protocolMajor: BACKGROUND_BOOKMARK_PROTOCOL_MAJOR,
    clientBuild: "client-build",
    sessionId: "workspace-session"
  });
  if (!result.ok) throw new Error(`Handshake was rejected: ${result.code}`);
  return result.value;
}

function requestEnvelope(
  operation: string,
  input: unknown,
  requestId = "request-1"
) {
  return {
    channel: BACKGROUND_BOOKMARK_CHANNEL,
    protocolMajor: BACKGROUND_BOOKMARK_PROTOCOL_MAJOR,
    clientBuild: "client-build",
    sessionId: "workspace-session",
    requestId,
    operation,
    input
  };
}
