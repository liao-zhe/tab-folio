import { describe, expect, it } from "vitest";
import {
  LegacyOperationError,
  toLegacyRuntimeFailureResponse
} from "../../../src/background/legacyBookmarkOperationResponses";
import type { PlatformTreeProjection } from "../../../src/bookmarks/categoryHomeLocator";

describe("Legacy runtime failure serialization", () => {
  it("sends a stable operation code and known Snapshot without its diagnostic", () => {
    const tree = { roots: [] } as unknown as PlatformTreeProjection;
    const response = toLegacyRuntimeFailureResponse(
      new LegacyOperationError(
        "native-move-failed",
        tree,
        "RAW_DIAGNOSTIC_CANARY"
      )
    );

    expect(response).toEqual({
      ok: false,
      code: "native-move-failed",
      tree
    });
    expect(JSON.stringify(response)).not.toContain("RAW_DIAGNOSTIC_CANARY");
  });

  it("maps an unexpected exception to one stable code without its message", () => {
    const response = toLegacyRuntimeFailureResponse(
      new Error("UNEXPECTED_EXCEPTION_CANARY")
    );

    expect(response).toEqual({
      ok: false,
      code: "unexpected-background-failure"
    });
    expect(JSON.stringify(response)).not.toContain("UNEXPECTED_EXCEPTION_CANARY");
  });
});
