export type WorkspaceSnapshotFreshness = "unavailable" | "current" | "uncertain";

export class WorkspaceSnapshotWriteBlocked extends Error {
  readonly kind = "workspace-snapshot-write-blocked";
  readonly name = "WorkspaceSnapshotWriteBlocked";

  constructor(readonly freshness: Exclude<WorkspaceSnapshotFreshness, "current">) {
    super(`workspace-snapshot-${freshness}`);
  }
}

export type WorkspaceSnapshotGate<TSnapshot> = Readonly<{
  refresh(): Promise<void>;
  execute<T>(
    start: (
      installKnownSnapshot: (snapshot: TSnapshot) => Promise<void>
    ) => Promise<T>
  ): Promise<T>;
}>;

export function createWorkspaceSnapshotGate<TSnapshot>(dependencies: Readonly<{
  loadSnapshot(): Promise<TSnapshot>;
  installSnapshot(snapshot: TSnapshot): void | Promise<void>;
}>): WorkspaceSnapshotGate<TSnapshot> {
  let freshness: WorkspaceSnapshotFreshness = "unavailable";
  let hasInstalledSnapshot = false;
  let lane: Promise<void> = Promise.resolve();

  const installKnownSnapshot = async (snapshot: TSnapshot) => {
    await dependencies.installSnapshot(snapshot);
    hasInstalledSnapshot = true;
    freshness = "current";
  };

  const refreshNow = async () => {
    try {
      await installKnownSnapshot(await dependencies.loadSnapshot());
    } catch (error) {
      freshness = hasInstalledSnapshot ? "uncertain" : "unavailable";
      throw error;
    }
  };

  const schedule = <T>(task: () => Promise<T>): Promise<T> => {
    const result = lane.then(task, task);
    lane = result.then(() => undefined, () => undefined);
    return result;
  };

  return {
    refresh() {
      return schedule(refreshNow);
    },
    execute(start) {
      if (freshness !== "current") {
        return Promise.reject(new WorkspaceSnapshotWriteBlocked(freshness));
      }
      return schedule(async () => {
        if (freshness !== "current") {
          throw new WorkspaceSnapshotWriteBlocked(freshness);
        }
        let installedKnownSnapshot = false;
        try {
          const result = await start(async (snapshot) => {
            await installKnownSnapshot(snapshot);
            installedKnownSnapshot = true;
          });
          if (!installedKnownSnapshot) {
            try {
              await refreshNow();
            } catch {
              // The accepted write result remains authoritative; freshness is now uncertain.
            }
          }
          return result;
        } catch (error) {
          if (!installedKnownSnapshot) {
            try {
              await refreshNow();
            } catch {
              // Preserve the operation failure; refresh only updates freshness.
            }
          }
          throw error;
        }
      });
    }
  };
}
