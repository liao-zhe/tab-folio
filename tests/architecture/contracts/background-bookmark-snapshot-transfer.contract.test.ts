import { describe, expect, it } from "vitest";
import type { PlatformTreeProjection } from "../../../src/bookmarks/categoryHomeLocator";
import {
  assembleBackgroundBookmarkSnapshotTransfer,
  assembleBackgroundBookmarkSnapshotTransferBundle,
  BACKGROUND_BOOKMARK_SNAPSHOT_TRANSFER_LIMITS,
  encodeBackgroundBookmarkSnapshotTransfer,
  type BackgroundBookmarkSnapshotTransferFrame
} from "../../../src/extension/backgroundBookmarkSnapshotTransfer";
import {
  BACKGROUND_BOOKMARK_CHANNEL,
  BACKGROUND_BOOKMARK_PROTOCOL_MAJOR
} from "../../../src/extension/backgroundBookmarkProtocol";

describe("Background Bookmark Snapshot Transfer", () => {
  it("encodes a strict header and assembles a complete ordered Snapshot candidate", async () => {
    const snapshot = nestedSnapshot();
    const transfer = await encodeBackgroundBookmarkSnapshotTransfer(snapshot, {
      sessionId: "session-1",
      snapshotId: "snapshot-1",
      limits: { maxFramePayloadBytes: 96 }
    });

    expect(transfer.ok).toBe(true);
    if (!transfer.ok) return;
    expect(transfer.header).toMatchObject({
      kind: "snapshot-transfer-header",
      channel: BACKGROUND_BOOKMARK_CHANNEL,
      protocolMajor: BACKGROUND_BOOKMARK_PROTOCOL_MAJOR,
      sessionId: "session-1",
      snapshotId: "snapshot-1",
      nodeCount: 3,
      frameCount: transfer.frames.length,
      encoding: "canonical-json-base64",
      integrity: { algorithm: "sha-256" }
    });
    expect(transfer.frames.length).toBeGreaterThan(1);
    transfer.frames.forEach((frame, sequence) => {
      expect(frame).toMatchObject({
        kind: "snapshot-transfer-frame",
        channel: BACKGROUND_BOOKMARK_CHANNEL,
        protocolMajor: BACKGROUND_BOOKMARK_PROTOCOL_MAJOR,
        sessionId: "session-1",
        snapshotId: "snapshot-1",
        sequence
      });
      expect(wireBytes(frame)).toBeLessThan(
        BACKGROUND_BOOKMARK_SNAPSHOT_TRANSFER_LIMITS.maxFrameWireBytes
      );
    });

    const assembled = await assembleBackgroundBookmarkSnapshotTransferBundle(transfer);

    expect(assembled).toEqual({
      ok: true,
      snapshot,
      nodeCount: 3,
      totalBytes: transfer.header.totalBytes
    });
  });

  it.each([
    {
      name: "missing frame",
      mutate(frames: readonly BackgroundBookmarkSnapshotTransferFrame[]) {
        return frames.slice(1);
      }
    },
    {
      name: "duplicate frame",
      mutate(frames: readonly BackgroundBookmarkSnapshotTransferFrame[]) {
        return [frames[0], frames[0], ...frames.slice(1)];
      }
    },
    {
      name: "out-of-order frame",
      mutate(frames: readonly BackgroundBookmarkSnapshotTransferFrame[]) {
        return [frames[1], frames[0], ...frames.slice(2)];
      }
    },
    {
      name: "malformed frame identity",
      mutate(frames: readonly BackgroundBookmarkSnapshotTransferFrame[]) {
        return [{ ...frames[0], snapshotId: "other-snapshot" }, ...frames.slice(1)];
      }
    },
    {
      name: "oversized frame envelope",
      mutate(frames: readonly BackgroundBookmarkSnapshotTransferFrame[]) {
        return [{ ...frames[0], payload: "x".repeat(256) }, ...frames.slice(1)];
      },
      maxFrameWireBytes: 128
    }
  ])("discards a $name without producing a partial candidate", async ({ mutate, maxFrameWireBytes }) => {
    const transfer = await encodeBackgroundBookmarkSnapshotTransfer(nestedSnapshot(), {
      sessionId: "session-1",
      snapshotId: "snapshot-1",
      limits: { maxFramePayloadBytes: 96 }
    });
    expect(transfer.ok).toBe(true);
    if (!transfer.ok) return;

    const assembled = await assembleBackgroundBookmarkSnapshotTransfer({
      header: transfer.header,
      frames: mutate(transfer.frames),
      sessionId: "session-1",
      limits: maxFrameWireBytes === undefined ? undefined : { maxFrameWireBytes }
    });

    expect(assembled).toEqual({ ok: false, code: "invalid-transfer" });
  });

  it("rejects integrity failures and decoded node-count mismatches", async () => {
    const transfer = await encodeBackgroundBookmarkSnapshotTransfer(nestedSnapshot(), {
      sessionId: "session-1",
      snapshotId: "snapshot-1",
      limits: { maxFramePayloadBytes: 96 }
    });
    expect(transfer.ok).toBe(true);
    if (!transfer.ok) return;

    await expect(assembleBackgroundBookmarkSnapshotTransfer({
      header: {
        ...transfer.header,
        integrity: { algorithm: "sha-256", value: "0".repeat(64) }
      },
      frames: transfer.frames,
      sessionId: "session-1"
    })).resolves.toEqual({ ok: false, code: "invalid-transfer" });
    await expect(assembleBackgroundBookmarkSnapshotTransfer({
      header: { ...transfer.header, nodeCount: 99 },
      frames: transfer.frames,
      sessionId: "session-1"
    })).resolves.toEqual({ ok: false, code: "invalid-transfer" });
  });

  it("rejects duplicate node ids before emitting frames", async () => {
    await expect(encodeBackgroundBookmarkSnapshotTransfer({
      roots: [
        {
          id: "root",
          title: "Bookmarks Bar",
          kind: "folder",
          rootRole: "category-home",
          children: [
            { id: "duplicate", title: "One", kind: "bookmark", url: "https://one.test", children: [] },
            { id: "duplicate", title: "Two", kind: "bookmark", url: "https://two.test", children: [] }
          ]
        }
      ],
      categoryHomeIdentity: {
        status: "supported",
        rootId: "root",
        expectedCategoryHomeId: "root",
        categoryHomeRole: "category-home"
      }
    }, {
      sessionId: "session-1",
      snapshotId: "snapshot-1"
    })).resolves.toEqual({ ok: false, code: "invalid-transfer" });
  });

  it("returns snapshot-limit-exceeded before emitting frames when aggregate limits are exceeded", async () => {
    await expect(encodeBackgroundBookmarkSnapshotTransfer(nestedSnapshot(), {
      sessionId: "session-1",
      snapshotId: "snapshot-1",
      limits: { maxSnapshotNodes: 2 }
    })).resolves.toEqual({ ok: false, code: "snapshot-limit-exceeded" });
    await expect(encodeBackgroundBookmarkSnapshotTransfer(nestedSnapshot(), {
      sessionId: "session-1",
      snapshotId: "snapshot-1",
      limits: { maxSnapshotBytes: 32 }
    })).resolves.toEqual({ ok: false, code: "snapshot-limit-exceeded" });
  });
});

function wireBytes(value: unknown): number {
  return new TextEncoder().encode(JSON.stringify(value)).byteLength;
}

function nestedSnapshot(): PlatformTreeProjection {
  return {
    roots: [
      {
        id: "root",
        title: "Bookmarks Bar",
        kind: "folder",
        rootRole: "category-home",
        children: [
          {
            id: "folder-1",
            parentId: "root",
            title: "Development",
            kind: "folder",
            children: [
              {
                id: "bookmark-1",
                parentId: "folder-1",
                title: "Example",
                kind: "bookmark",
                url: "https://example.com",
                children: []
              }
            ]
          }
        ]
      }
    ],
    categoryHomeIdentity: {
      status: "supported",
      rootId: "root",
      expectedCategoryHomeId: "root",
      categoryHomeRole: "category-home"
    }
  };
}
