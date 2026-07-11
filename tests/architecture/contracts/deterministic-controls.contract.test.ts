import { describe, expect, it } from "vitest";
import { createCallFaultControl } from "../support/call-fault-control";
import { createManualClock, createSequentialIds } from "../support/deterministic-values";
import { createManualDisconnect } from "../support/manual-disconnect";
import { createManualInvalidation } from "../support/manual-invalidation";
import { createQueuedProviderControl } from "../support/queued-provider-control";

describe("Deterministic architecture controls", () => {
  it("controls time and generated ids without a real clock or randomness", () => {
    const clock = createManualClock(1_000);
    const ids = createSequentialIds("bookmark-", 7);

    expect(clock.now()).toBe(1_000);
    clock.advanceBy(250);
    expect(clock.now()).toBe(1_250);
    clock.set(5_000);
    expect(clock.now()).toBe(5_000);
    expect([ids.next(), ids.next(), ids.next()]).toEqual(["bookmark-7", "bookmark-8", "bookmark-9"]);
  });

  it("emits invalidations synchronously in order and supports unsubscribe", () => {
    const invalidation = createManualInvalidation<string>();
    const firstSubscriber: string[] = [];
    const secondSubscriber: string[] = [];
    const unsubscribeFirst = invalidation.subscribe((value) => firstSubscriber.push(value));
    invalidation.subscribe((value) => secondSubscriber.push(value));

    invalidation.emit("tree-1");
    unsubscribeFirst();
    invalidation.emit("tree-2");

    expect(firstSubscriber).toEqual(["tree-1"]);
    expect(secondSubscriber).toEqual(["tree-1", "tree-2"]);
    expect(invalidation.history()).toEqual(["tree-1", "tree-2"]);
  });

  it("scripts persistence-style fail-next and fail-at outcomes", () => {
    type PersistenceAttempt = { operation: "load" | "save"; key: string };
    const faults = createCallFaultControl<PersistenceAttempt>();

    faults.failNext(new Error("quota exceeded"), (attempt) => attempt.operation === "save");
    faults.beforeCall({ operation: "load", key: "preferences" });
    expect(() => faults.beforeCall({ operation: "save", key: "preferences" })).toThrow("quota exceeded");
    expect(() => faults.beforeCall({ operation: "save", key: "preferences" })).not.toThrow();

    faults.failAt(5, new Error("storage unavailable"));
    faults.beforeCall({ operation: "load", key: "categories" });
    expect(() => faults.beforeCall({ operation: "save", key: "categories" })).toThrow("storage unavailable");
    expect(faults.attempts()).toEqual([
      { operation: "load", key: "preferences" },
      { operation: "save", key: "preferences" },
      { operation: "save", key: "preferences" },
      { operation: "load", key: "categories" },
      { operation: "save", key: "categories" }
    ]);
  });

  it("queues Provider responses, errors, and deferred completion in FIFO order", async () => {
    type Request = { query: string };
    type Response = { bookmarkIds: string[] };
    const provider = createQueuedProviderControl<Request, Response>();
    provider.enqueueResponse({ bookmarkIds: ["bookmark-1"] });
    provider.enqueueError(new Error("provider unavailable"));
    const deferred = provider.deferNext();

    await expect(provider.invoke({ query: "first" })).resolves.toEqual({ bookmarkIds: ["bookmark-1"] });
    await expect(provider.invoke({ query: "second" })).rejects.toThrow("provider unavailable");

    const pending = provider.invoke({ query: "third" });
    deferred.resolve({ bookmarkIds: ["bookmark-3"] });
    await expect(pending).resolves.toEqual({ bookmarkIds: ["bookmark-3"] });
    await expect(provider.invoke({ query: "unexpected" })).rejects.toThrow("No Provider outcome was queued");
    expect(provider.requests()).toEqual([
      { query: "first" },
      { query: "second" },
      { query: "third" },
      { query: "unexpected" }
    ]);
  });

  it("disconnects Runtime explicitly once and preserves the first reason", () => {
    const runtime = createManualDisconnect<string>();
    const observedReasons: string[] = [];
    runtime.subscribe((reason) => observedReasons.push(reason));

    runtime.disconnect("worker-restart");
    runtime.disconnect("ignored-second-disconnect");

    expect(runtime.state()).toBe("disconnected");
    expect(runtime.reason()).toBe("worker-restart");
    expect(observedReasons).toEqual(["worker-restart"]);
  });
});
