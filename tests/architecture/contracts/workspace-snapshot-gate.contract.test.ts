import { describe, expect, it } from "vitest";
import {
  RuntimeOperationFailure,
  RuntimePortFailure
} from "../../../src/extension/runtimeMessaging";
import {
  createWorkspaceSnapshotGate,
  WorkspaceSnapshotWriteBlocked
} from "../../../src/floating/workspaceSnapshotGate";

describe("Workspace Snapshot Gate", () => {
  it("installs refreshed and write-result Snapshots before the write settles", async () => {
    const events: string[] = [];
    const gate = createWorkspaceSnapshotGate({
      loadSnapshot: async () => {
        events.push("refresh-loaded");
        return "initial";
      },
      installSnapshot: async (snapshot: string) => {
        events.push(`installed:${snapshot}`);
      }
    });

    await gate.refresh();
    const result = await gate.execute(async (installKnownSnapshot) => {
      events.push("write-started");
      await installKnownSnapshot("after-write");
      events.push("write-settled");
      return "completed";
    });

    expect(result).toBe("completed");
    expect(events).toEqual([
      "refresh-loaded",
      "installed:initial",
      "write-started",
      "installed:after-write",
      "write-settled"
    ]);
  });

  it("preserves a snapshotless accepted outcome and blocks writes when refresh fails", async () => {
    let readCalls = 0;
    let writeCalls = 0;
    const accepted = { status: "partial" } as const;
    const gate = createWorkspaceSnapshotGate<string>({
      loadSnapshot: async () => {
        readCalls += 1;
        if (readCalls === 1) return "initial";
        throw new Error("refresh failed");
      },
      installSnapshot: async () => undefined
    });
    await gate.refresh();

    const result = await gate.execute(async () => {
      writeCalls += 1;
      return accepted;
    });
    const blocked = await gate.execute(async () => {
      writeCalls += 1;
      return "must-not-run";
    }).catch((error: unknown) => error);

    expect(result).toBe(accepted);
    expect(blocked).toBeInstanceOf(WorkspaceSnapshotWriteBlocked);
    expect(blocked).toMatchObject({ freshness: "uncertain" });
    expect(readCalls).toBe(2);
    expect(writeCalls).toBe(1);
  });

  it("refreshes once after a no-Snapshot operation failure without replaying the write", async () => {
    const installed: string[] = [];
    const snapshots = ["initial", "refreshed"];
    let readCalls = 0;
    let writeCalls = 0;
    const gate = createWorkspaceSnapshotGate({
      loadSnapshot: async () => snapshots[readCalls++] ?? "unexpected",
      installSnapshot: async (snapshot: string) => {
        installed.push(snapshot);
      }
    });
    await gate.refresh();
    const failure = new RuntimeOperationFailure("plan-snapshot-unavailable");

    const result = gate.execute(async () => {
      writeCalls += 1;
      throw failure;
    });

    await expect(result).rejects.toBe(failure);
    expect(writeCalls).toBe(1);
    expect(readCalls).toBe(2);
    expect(installed).toEqual(["initial", "refreshed"]);
  });

  it("preserves the operation failure and blocks later writes when recovery refresh fails", async () => {
    const installed: string[] = [];
    let readCalls = 0;
    let writeCalls = 0;
    const refreshFailure = new Error("refresh failed");
    const gate = createWorkspaceSnapshotGate<string>({
      loadSnapshot: async () => {
        readCalls += 1;
        if (readCalls === 1) return "initial";
        throw refreshFailure;
      },
      installSnapshot: async (snapshot: string) => {
        installed.push(snapshot);
      }
    });
    await gate.refresh();
    const operationFailure = new RuntimeOperationFailure("plan-snapshot-unavailable");

    const firstResult = gate.execute(async () => {
      writeCalls += 1;
      throw operationFailure;
    });

    await expect(firstResult).rejects.toBe(operationFailure);
    const secondResult = gate.execute(async () => {
      writeCalls += 1;
      return "must-not-run";
    });
    const blocked = await secondResult.catch((error: unknown) => error);

    expect(blocked).toBeInstanceOf(WorkspaceSnapshotWriteBlocked);
    expect(blocked).toMatchObject({ freshness: "uncertain" });
    expect(writeCalls).toBe(1);
    expect(readCalls).toBe(2);
    expect(installed).toEqual(["initial"]);
  });

  it("serializes overlapping writes and checks freshness when each thunk starts", async () => {
    let releaseFirst!: () => void;
    const firstHeld = new Promise<void>((resolve) => {
      releaseFirst = resolve;
    });
    let readCalls = 0;
    const starts: string[] = [];
    const gate = createWorkspaceSnapshotGate({
      loadSnapshot: async () => {
        readCalls += 1;
        if (readCalls === 1) return "initial";
        throw new Error("refresh failed");
      },
      installSnapshot: async () => undefined
    });
    await gate.refresh();
    const operationFailure = new RuntimeOperationFailure("plan-snapshot-unavailable");

    const first = gate.execute(async () => {
      starts.push("first");
      await firstHeld;
      throw operationFailure;
    });
    const second = gate.execute(async () => {
      starts.push("second");
      return "must-not-run";
    });
    const firstSettled = first.catch((error: unknown) => error);
    const secondSettled = second.catch((error: unknown) => error);

    await Promise.resolve();
    expect(starts).toEqual(["first"]);
    releaseFirst();
    expect(await firstSettled).toBe(operationFailure);
    expect(await secondSettled).toMatchObject({ freshness: "uncertain" });
    expect(starts).toEqual(["first"]);
    expect(readCalls).toBe(2);
  });

  it("recovers from a Runtime Port failure only after an explicit successful refresh", async () => {
    let readCalls = 0;
    let writeCalls = 0;
    const gate = createWorkspaceSnapshotGate<string>({
      loadSnapshot: async () => {
        readCalls += 1;
        if (readCalls === 1) return "initial";
        if (readCalls === 2) throw new Error("recovery refresh failed");
        return "recovered";
      },
      installSnapshot: async () => undefined
    });
    await gate.refresh();
    const portFailure = new RuntimePortFailure(
      "runtime-last-error",
      "RAW_RUNTIME_CANARY"
    );

    const failed = gate.execute(async () => {
      writeCalls += 1;
      throw portFailure;
    });
    await expect(failed).rejects.toBe(portFailure);
    await expect(gate.execute(async () => {
      writeCalls += 1;
      return "must-not-run";
    })).rejects.toMatchObject({ freshness: "uncertain" });

    await gate.refresh();
    const result = await gate.execute(async (installKnownSnapshot) => {
      writeCalls += 1;
      await installKnownSnapshot("after-recovery-write");
      return "completed";
    });

    expect(result).toBe("completed");
    expect(portFailure).toMatchObject({
      code: "runtime-last-error",
      diagnostic: "RAW_RUNTIME_CANARY"
    });
    expect(readCalls).toBe(3);
    expect(writeCalls).toBe(2);
  });

  it("installs a known rejection Snapshot without refreshing", async () => {
    const installed: string[] = [];
    let readCalls = 0;
    const gate = createWorkspaceSnapshotGate({
      loadSnapshot: async () => {
        readCalls += 1;
        return "initial";
      },
      installSnapshot: async (snapshot: string) => {
        installed.push(snapshot);
      }
    });
    await gate.refresh();
    const rejection = new RuntimeOperationFailure("bookmark-not-found");

    const result = gate.execute(async (installKnownSnapshot) => {
      await installKnownSnapshot("known-rejection");
      throw rejection;
    });

    await expect(result).rejects.toBe(rejection);
    expect(readCalls).toBe(1);
    expect(installed).toEqual(["initial", "known-rejection"]);
  });

  it("blocks the first write when no refresh has installed a Snapshot", async () => {
    let writeCalls = 0;
    const refreshFailure = new Error("initial refresh failed");
    const gate = createWorkspaceSnapshotGate<string>({
      loadSnapshot: async () => {
        throw refreshFailure;
      },
      installSnapshot: async () => undefined
    });

    await expect(gate.refresh()).rejects.toBe(refreshFailure);
    await expect(gate.execute(async () => {
      writeCalls += 1;
      return "must-not-run";
    })).rejects.toMatchObject({ freshness: "unavailable" });
    expect(writeCalls).toBe(0);
  });

  it("finishes an active refresh before starting a queued write", async () => {
    let releaseRefresh!: () => void;
    let readCalls = 0;
    const events: string[] = [];
    const gate = createWorkspaceSnapshotGate<string>({
      loadSnapshot: async () => {
        readCalls += 1;
        if (readCalls === 1) return "initial";
        events.push("refresh-started");
        return new Promise<string>((resolve) => {
          releaseRefresh = () => resolve("external-refresh");
        });
      },
      installSnapshot: async (snapshot) => {
        events.push(`installed:${snapshot}`);
      }
    });
    await gate.refresh();
    events.length = 0;

    const refresh = gate.refresh();
    const write = gate.execute(async (installKnownSnapshot) => {
      events.push("write-started");
      await installKnownSnapshot("after-write");
      return "completed";
    });

    await Promise.resolve();
    expect(events).toEqual(["refresh-started"]);
    releaseRefresh();
    await refresh;
    await expect(write).resolves.toBe("completed");
    expect(events).toEqual([
      "refresh-started",
      "installed:external-refresh",
      "write-started",
      "installed:after-write"
    ]);
  });

  it("does not queue a write requested while the initial refresh is unavailable", async () => {
    let releaseRefresh!: () => void;
    let writeCalls = 0;
    const gate = createWorkspaceSnapshotGate<string>({
      loadSnapshot: () => new Promise<string>((resolve) => {
        releaseRefresh = () => resolve("initial");
      }),
      installSnapshot: async () => undefined
    });

    const refresh = gate.refresh();
    await Promise.resolve();
    const attemptedWrite = gate.execute(async () => {
      writeCalls += 1;
      return "must-not-run";
    }).catch((error: unknown) => error);
    releaseRefresh();
    await refresh;
    const blocked = await attemptedWrite;

    expect(blocked).toBeInstanceOf(WorkspaceSnapshotWriteBlocked);
    expect(blocked).toMatchObject({ freshness: "unavailable" });
    expect(writeCalls).toBe(0);
  });
});
