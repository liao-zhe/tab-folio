import { describe, expect, it } from "vitest";
import {
  BACKGROUND_BOOKMARK_CHANNEL,
  BACKGROUND_BOOKMARK_PORT_NAME,
  BACKGROUND_BOOKMARK_PROTOCOL_MAJOR,
  BACKGROUND_BOOKMARK_PROTOCOL_LIMITS,
  type BackgroundBookmarkBoundaryFailure,
  createBackgroundBookmarkHandshakeReady,
  createBackgroundBookmarkInvalidation,
  createBackgroundBookmarkRequestDecoder,
  createBackgroundBookmarkWireResponse,
  decodeBackgroundBookmarkHandshake,
  decodeBackgroundBookmarkNativeId,
  decodeBackgroundBookmarkOrderedNativeIds,
  decodeBackgroundBookmarkPath,
  decodeBackgroundBookmarkTitle,
  decodeBackgroundBookmarkUrl,
  isBackgroundBookmarkHandshakeReady,
  isBackgroundBookmarkInvalidation,
  isBackgroundBookmarkWireResponse
} from "../../../src/extension/backgroundBookmarkProtocol";

function acceptedHandshake(clientBuild = "client-build", sessionId = "workspace-session") {
  const result = decodeBackgroundBookmarkHandshake({
    channel: BACKGROUND_BOOKMARK_CHANNEL,
    protocolMajor: BACKGROUND_BOOKMARK_PROTOCOL_MAJOR,
    clientBuild,
    sessionId
  });
  if (!result.ok) throw new Error(`Handshake was rejected: ${result.code}`);
  return result.value;
}

function requestEnvelope(
  operation: string,
  input: unknown,
  overrides: Readonly<Record<string, unknown>> = {}
) {
  return {
    channel: BACKGROUND_BOOKMARK_CHANNEL,
    protocolMajor: BACKGROUND_BOOKMARK_PROTOCOL_MAJOR,
    clientBuild: "client-build",
    sessionId: "workspace-session",
    requestId: "request-1",
    operation,
    input,
    ...overrides
  };
}

describe("Background Bookmark Protocol", () => {
  it("accepts different client builds on the named channel when the protocol major matches", () => {
    expect(BACKGROUND_BOOKMARK_PORT_NAME).toBe("tabfolio:background-bookmark-port");
    expect(BACKGROUND_BOOKMARK_CHANNEL).toBe("tabfolio:background-bookmarks");

    expect(decodeBackgroundBookmarkHandshake({
      channel: BACKGROUND_BOOKMARK_CHANNEL,
      protocolMajor: BACKGROUND_BOOKMARK_PROTOCOL_MAJOR,
      clientBuild: "2026.07.13-internal-tracer",
      sessionId: "workspace-session-1"
    })).toEqual({
      ok: true,
      value: {
        channel: BACKGROUND_BOOKMARK_CHANNEL,
        protocolMajor: BACKGROUND_BOOKMARK_PROTOCOL_MAJOR,
        clientBuild: "2026.07.13-internal-tracer",
        sessionId: "workspace-session-1"
      }
    });

    expect(decodeBackgroundBookmarkHandshake({
      channel: BACKGROUND_BOOKMARK_CHANNEL,
      protocolMajor: BACKGROUND_BOOKMARK_PROTOCOL_MAJOR,
      clientBuild: "different-build-same-major",
      sessionId: "workspace-session-2"
    })).toMatchObject({ ok: true });
  });

  it("rejects incompatible, malformed, extra-field, and control-bearing handshakes", () => {
    const valid = {
      channel: BACKGROUND_BOOKMARK_CHANNEL,
      protocolMajor: BACKGROUND_BOOKMARK_PROTOCOL_MAJOR,
      clientBuild: "client-build",
      sessionId: "workspace-session"
    };

    expect(decodeBackgroundBookmarkHandshake({
      ...valid,
      protocolMajor: BACKGROUND_BOOKMARK_PROTOCOL_MAJOR + 1
    })).toEqual({ ok: false, code: "protocol-incompatible" });
    expect(decodeBackgroundBookmarkHandshake({
      channel: valid.channel,
      protocolMajor: valid.protocolMajor,
      sessionId: valid.sessionId
    })).toEqual({ ok: false, code: "invalid-envelope" });
    expect(decodeBackgroundBookmarkHandshake({ ...valid, legacy: true })).toEqual({
      ok: false,
      code: "invalid-envelope"
    });
    expect(decodeBackgroundBookmarkHandshake({ ...valid, sessionId: "session\u0000id" })).toEqual({
      ok: false,
      code: "invalid-envelope"
    });
  });

  it("decodes read and move requests into typed commands for the accepted session", () => {
    const decoder = createBackgroundBookmarkRequestDecoder(acceptedHandshake());

    expect(decoder.decode(requestEnvelope("read-snapshot", {}))).toEqual({
      ok: true,
      value: {
        requestId: "request-1",
        command: { type: "read-snapshot" }
      }
    });
    expect(decoder.decode(requestEnvelope("move-bookmark", {
      bookmarkId: "bookmark-1",
      destination: { type: "category-folder", folderId: "category-1" }
    }, { requestId: "request-2" }))).toEqual({
      ok: true,
      value: {
        requestId: "request-2",
        command: {
          type: "move-bookmark",
          bookmarkId: "bookmark-1",
          destination: { type: "category-folder", folderId: "category-1" }
        }
      }
    });
  });

  it("decodes provider-originated Web Suggestion saves only through the dedicated URL intent", () => {
    const decoder = createBackgroundBookmarkRequestDecoder(acceptedHandshake());

    expect(decoder.decode(requestEnvelope("save-web-suggestion", {
      title: "  External   Guide  ",
      url: "https://web.example/guide",
      destination: { type: "category-folder", folderId: "category-1" }
    }, { requestId: "request-save-suggestion" }))).toEqual({
      ok: true,
      value: {
        requestId: "request-save-suggestion",
        command: {
          type: "save-web-suggestion",
          title: "External Guide",
          url: "https://web.example/guide",
          destination: { type: "category-folder", folderId: "category-1" }
        }
      }
    });

    expect(decoder.decode(requestEnvelope("save-web-suggestion", {
      title: "External Guide",
      url: "https://web.example/guide",
      destination: { type: "category-folder", folderId: "category-1" },
      contextId: "must-not-reuse-originating-page-context"
    }, { requestId: "request-extra" }))).toEqual({ ok: false, code: "invalid-input" });
    expect(decoder.decode(requestEnvelope("save-web-suggestion", {
      title: "External Guide",
      url: "https://user:secret@web.example/private",
      destination: { type: "category-folder", folderId: "category-1" }
    }, { requestId: "request-credential-url" }))).toEqual({ ok: false, code: "invalid-input" });
    expect(decoder.decode(requestEnvelope("save-web-suggestion", {
      title: "External Guide",
      url: "https://web.example/guide"
    }, { requestId: "request-missing-destination" }))).toEqual({ ok: false, code: "invalid-input" });
  });
  it("rejects invalid envelopes and incompatible request protocol before input decoding", () => {
    const decoder = createBackgroundBookmarkRequestDecoder(acceptedHandshake());
    const valid = requestEnvelope("read-snapshot", {});

    const { input: _input, ...missingInput } = valid;
    void _input;
    expect(decoder.decode(missingInput)).toEqual({ ok: false, code: "invalid-envelope" });
    expect(decoder.decode({ ...valid, extra: true })).toEqual({
      ok: false,
      code: "invalid-envelope"
    });
    expect(decoder.decode({ ...valid, requestId: "request\u0000id" })).toEqual({
      ok: false,
      code: "invalid-envelope"
    });
    expect(decoder.decode({
      ...valid,
      protocolMajor: BACKGROUND_BOOKMARK_PROTOCOL_MAJOR + 1
    })).toEqual({ ok: false, code: "protocol-incompatible" });
    expect(decoder.decode({ ...valid, sessionId: "another-session" })).toEqual({
      ok: false,
      code: "invalid-envelope"
    });
  });

  it("rejects unknown operations, operation-specific extra fields, and native-id violations", () => {
    const decoder = createBackgroundBookmarkRequestDecoder(acceptedHandshake());

    expect(decoder.decode(requestEnvelope("legacy-move", {}))).toEqual({
      ok: false,
      code: "unknown-operation"
    });
    expect(decoder.decode(requestEnvelope("read-snapshot", {}))).toEqual({
      ok: false,
      code: "request-replayed"
    });
    expect(decoder.decode(requestEnvelope("read-snapshot", { legacy: true }, {
      requestId: "request-2"
    }))).toEqual({ ok: false, code: "invalid-input" });
    expect(decoder.decode(requestEnvelope("read-snapshot", new Date(0), {
      requestId: "request-date-input"
    }))).toEqual({ ok: false, code: "invalid-input" });
    expect(decoder.decode(requestEnvelope("move-bookmark", {
      bookmarkId: "bookmark-1",
      destination: { type: "category-folder", folderId: "category-1" },
      url: "https://example.com/not-part-of-a-move"
    }, { requestId: "request-3" }))).toEqual({ ok: false, code: "invalid-input" });
    expect(decoder.decode(requestEnvelope("move-bookmark", {
      bookmarkId: "bookmark\u0000id",
      destination: { type: "category-folder", folderId: "category-1" }
    }, { requestId: "request-4" }))).toEqual({ ok: false, code: "invalid-input" });
    expect(decoder.decode(requestEnvelope("move-bookmark", {
      bookmarkId: "b".repeat(257),
      destination: { type: "category-folder", folderId: "category-1" }
    }, { requestId: "request-5" }))).toEqual({ ok: false, code: "limit-exceeded" });
    expect(decoder.decode(requestEnvelope("move-bookmark", {
      bookmarkId: "bookmark-1",
      destination: { type: "all-bookmarks" }
    }, { requestId: "request-6" }))).toEqual({
      ok: false,
      code: "invalid-input"
    });
  });

  it("detects request-id replay within one session without rejecting a fresh id", () => {
    const decoder = createBackgroundBookmarkRequestDecoder(acceptedHandshake());

    expect(decoder.decode(requestEnvelope("read-snapshot", {}))).toMatchObject({ ok: true });
    expect(decoder.decode(requestEnvelope("move-bookmark", {
      bookmarkId: "bookmark-1",
      destination: {
        type: "category-folder",
        folderId: "category-1"
      }
    }))).toEqual({ ok: false, code: "request-replayed" });
    expect(decoder.decode(requestEnvelope("read-snapshot", {}, {
      requestId: "request-2"
    }))).toMatchObject({ ok: true });
  });

  it("enforces native-id and title character limits without normalizing controls", () => {
    expect(decodeBackgroundBookmarkNativeId("n".repeat(256))).toMatchObject({ ok: true });
    expect(decodeBackgroundBookmarkNativeId("n".repeat(257))).toEqual({
      ok: false,
      code: "limit-exceeded"
    });
    expect(decodeBackgroundBookmarkNativeId("native\u007fid")).toEqual({
      ok: false,
      code: "invalid-input"
    });

    expect(decodeBackgroundBookmarkTitle("t".repeat(512))).toMatchObject({ ok: true });
    expect(decodeBackgroundBookmarkTitle("t".repeat(513))).toEqual({
      ok: false,
      code: "limit-exceeded"
    });
    expect(decodeBackgroundBookmarkTitle("title\u000aline")).toEqual({
      ok: false,
      code: "invalid-input"
    });
  });

  it("accepts only bounded absolute HTTP(S) URLs without credentials or controls", () => {
    const prefix = "https://example.com/";
    const maxUrl = prefix + "a".repeat(
      BACKGROUND_BOOKMARK_PROTOCOL_LIMITS.urlBytes - new TextEncoder().encode(prefix).byteLength
    );

    expect(decodeBackgroundBookmarkUrl(maxUrl)).toMatchObject({ ok: true });
    expect(decodeBackgroundBookmarkUrl(`${maxUrl}a`)).toEqual({
      ok: false,
      code: "limit-exceeded"
    });
    for (const invalid of [
      "/relative",
      "ftp://example.com/file",
      "https://user:secret@example.com/private",
      "https://example.com/control\u0000"
    ]) {
      expect(decodeBackgroundBookmarkUrl(invalid)).toEqual({
        ok: false,
        code: "invalid-input"
      });
    }
  });

  it("enforces ancestor-path segment, segment-character, and total-character limits", () => {
    expect(decodeBackgroundBookmarkPath(Array.from({ length: 32 }, () => "a"))).toMatchObject({
      ok: true
    });
    expect(decodeBackgroundBookmarkPath(Array.from({ length: 33 }, () => "a"))).toEqual({
      ok: false,
      code: "limit-exceeded"
    });
    expect(decodeBackgroundBookmarkPath(["p".repeat(128)])).toMatchObject({ ok: true });
    expect(decodeBackgroundBookmarkPath(["p".repeat(129)])).toEqual({
      ok: false,
      code: "limit-exceeded"
    });
    expect(decodeBackgroundBookmarkPath(Array.from({ length: 16 }, () => "p".repeat(128))))
      .toMatchObject({ ok: true });
    expect(decodeBackgroundBookmarkPath(Array.from({ length: 17 }, () => "p".repeat(128))))
      .toEqual({ ok: false, code: "limit-exceeded" });
    expect(decodeBackgroundBookmarkPath(Array.from({ length: 5 }, () => "界".repeat(128))))
      .toMatchObject({ ok: true });
    expect(decodeBackgroundBookmarkPath(Array.from({ length: 6 }, () => "界".repeat(128))))
      .toEqual({ ok: false, code: "limit-exceeded" });
    expect(decodeBackgroundBookmarkPath(["valid", "control\u0001segment"])).toEqual({
      ok: false,
      code: "invalid-input"
    });
  });

  it("enforces ordered-item count, unique identities, and item decoding", () => {
    const maximum = Array.from({ length: 1_000 }, (_, index) => `native-${index}`);

    expect(decodeBackgroundBookmarkOrderedNativeIds(maximum)).toMatchObject({ ok: true });
    expect(decodeBackgroundBookmarkOrderedNativeIds([...maximum, "native-1000"])).toEqual({
      ok: false,
      code: "limit-exceeded"
    });
    expect(decodeBackgroundBookmarkOrderedNativeIds(["native-1", "native-1"])).toEqual({
      ok: false,
      code: "invalid-input"
    });
    expect(decodeBackgroundBookmarkOrderedNativeIds(["native-1", 2])).toEqual({
      ok: false,
      code: "invalid-input"
    });
  });

  it("caps serialized commands at two MiB by UTF-8 bytes before operation decoding", () => {
    const commandAtSize = (targetBytes: number, requestId: string) => {
      const envelope = requestEnvelope("read-snapshot", { padding: "" }, { requestId });
      const baseBytes = new TextEncoder().encode(JSON.stringify(envelope)).byteLength;
      return requestEnvelope("read-snapshot", {
        padding: "x".repeat(targetBytes - baseBytes)
      }, { requestId });
    };
    const decoder = createBackgroundBookmarkRequestDecoder(acceptedHandshake());

    expect(decoder.decode(commandAtSize(
      BACKGROUND_BOOKMARK_PROTOCOL_LIMITS.serializedCommandBytes,
      "request-at-limit"
    ))).toEqual({ ok: false, code: "invalid-input" });
    expect(decoder.decode(commandAtSize(
      BACKGROUND_BOOKMARK_PROTOCOL_LIMITS.serializedCommandBytes + 1,
      "request-over-limit"
    ))).toEqual({ ok: false, code: "limit-exceeded" });
  });

  it("constructs and strictly identifies the ready handshake and invalidation events", () => {
    const handshake = acceptedHandshake();
    const ready = createBackgroundBookmarkHandshakeReady(handshake);
    const invalidation = createBackgroundBookmarkInvalidation(handshake);

    expect(ready).toEqual({
      kind: "handshake-ready",
      channel: BACKGROUND_BOOKMARK_CHANNEL,
      protocolMajor: BACKGROUND_BOOKMARK_PROTOCOL_MAJOR,
      clientBuild: "client-build",
      sessionId: "workspace-session"
    });
    expect(isBackgroundBookmarkHandshakeReady(ready)).toBe(true);
    expect(isBackgroundBookmarkHandshakeReady({ ...ready, extra: true })).toBe(false);
    expect(isBackgroundBookmarkHandshakeReady({
      ...ready,
      protocolMajor: BACKGROUND_BOOKMARK_PROTOCOL_MAJOR + 1
    })).toBe(false);

    expect(invalidation).toEqual({
      kind: "snapshot-invalidated",
      channel: BACKGROUND_BOOKMARK_CHANNEL,
      protocolMajor: BACKGROUND_BOOKMARK_PROTOCOL_MAJOR,
      sessionId: "workspace-session"
    });
    expect(isBackgroundBookmarkInvalidation(invalidation)).toBe(true);
    expect(isBackgroundBookmarkInvalidation({ ...invalidation, sessionId: "bad\u0000session" }))
      .toBe(false);
  });

  it("constructs and strictly identifies success and boundary-failure responses", () => {
    const handshake = acceptedHandshake();
    const success = createBackgroundBookmarkWireResponse(handshake, "request-1", {
      ok: true,
      value: { status: "available", snapshot: ["known-tree"] }
    });
    const authorizationFailure: BackgroundBookmarkBoundaryFailure = {
      ok: false,
      code: "forbidden-caller"
    };
    const rejected = createBackgroundBookmarkWireResponse(
      handshake,
      "request-2",
      authorizationFailure
    );

    expect(success).toEqual({
      kind: "response",
      channel: BACKGROUND_BOOKMARK_CHANNEL,
      protocolMajor: BACKGROUND_BOOKMARK_PROTOCOL_MAJOR,
      sessionId: "workspace-session",
      requestId: "request-1",
      result: {
        ok: true,
        value: { status: "available", snapshot: ["known-tree"] }
      }
    });
    expect(isBackgroundBookmarkWireResponse(success)).toBe(true);
    expect(isBackgroundBookmarkWireResponse(rejected)).toBe(true);
    expect(isBackgroundBookmarkWireResponse({ ...success, extra: true })).toBe(false);
    expect(isBackgroundBookmarkWireResponse({
      ...rejected,
      result: { ok: false, code: "implementation-detail" }
    })).toBe(false);
    expect(isBackgroundBookmarkWireResponse({
      ...rejected,
      result: { ...authorizationFailure, diagnostic: "private input" }
    })).toBe(false);
  });
});
