export type ManualDisconnect<TReason> = {
  subscribe(listener: (reason: TReason) => void): () => void;
  disconnect(reason: TReason): void;
  state(): "connected" | "disconnected";
  reason(): TReason | undefined;
};

export function createManualDisconnect<TReason>(): ManualDisconnect<TReason> {
  const listeners = new Set<(reason: TReason) => void>();
  let connectionState: "connected" | "disconnected" = "connected";
  let disconnectReason: TReason | undefined;

  return {
    subscribe(listener) {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    disconnect(reason) {
      if (connectionState === "disconnected") return;
      connectionState = "disconnected";
      disconnectReason = reason;
      [...listeners].forEach((listener) => listener(reason));
    },
    state: () => connectionState,
    reason: () => disconnectReason
  };
}
