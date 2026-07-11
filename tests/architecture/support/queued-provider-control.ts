import { createDeferred, type Deferred } from "./deferred";

type ProviderOutcome<TResponse> =
  | { type: "response"; value: TResponse }
  | { type: "error"; error: Error }
  | { type: "deferred"; deferred: Deferred<TResponse> };

export type QueuedProviderControl<TRequest, TResponse> = {
  enqueueResponse(value: TResponse): void;
  enqueueError(error: Error): void;
  deferNext(): Deferred<TResponse>;
  invoke(request: TRequest): Promise<TResponse>;
  requests(): readonly TRequest[];
};

export function createQueuedProviderControl<TRequest, TResponse>(): QueuedProviderControl<TRequest, TResponse> {
  const outcomes: ProviderOutcome<TResponse>[] = [];
  const recordedRequests: TRequest[] = [];

  return {
    enqueueResponse(value) {
      outcomes.push({ type: "response", value });
    },
    enqueueError(error) {
      outcomes.push({ type: "error", error });
    },
    deferNext() {
      const deferred = createDeferred<TResponse>();
      outcomes.push({ type: "deferred", deferred });
      return deferred;
    },
    async invoke(request) {
      recordedRequests.push(request);
      const outcome = outcomes.shift();
      if (!outcome) throw new Error("No Provider outcome was queued");
      if (outcome.type === "error") throw outcome.error;
      if (outcome.type === "deferred") return outcome.deferred.promise;
      return outcome.value;
    },
    requests: () => [...recordedRequests]
  };
}
