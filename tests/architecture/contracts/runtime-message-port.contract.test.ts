import { describe, expect, it } from "vitest";
import {
  createChromiumRuntimeMessageTransport,
  createRuntimeMessageClient,
  installAndUnwrapRuntimeWriteResponse,
  RuntimePortFailure,
  type ChromiumRuntimeDependency
} from "../../../src/extension/runtimeMessaging";

describe("Runtime message port", () => {
  it("keeps a background domain rejection as a normal response value", async () => {
    const domainResponse = {
      ok: false,
      code: "bookmark-not-found",
      tree: { revision: "fresh-rejection" }
    } as const;
    const { client, transportAttemptCount } = memoryChromiumRuntime({
      status: "response",
      value: domainResponse
    });

    await expect(client.send({ type: "write" })).resolves.toBe(domainResponse);
    expect(transportAttemptCount()).toBe(1);
  });

  it.each([
    {
      name: "an unavailable runtime",
      scenario: { status: "unavailable" },
      code: "runtime-unavailable",
      diagnostic: "Extension runtime is unavailable"
    },
    {
      name: "runtime.lastError",
      scenario: {
        status: "response",
        value: undefined,
        lastError: "Receiving end does not exist"
      },
      code: "runtime-last-error",
      diagnostic: "Receiving end does not exist"
    },
    {
      name: "an empty response",
      scenario: { status: "response", value: undefined },
      code: "empty-response",
      diagnostic: "Empty extension response"
    }
  ] as const)("rejects $name once as a typed port failure", async ({ scenario, code, diagnostic }) => {
    const { client, transportAttemptCount } = memoryChromiumRuntime(scenario);

    const failure = await client.send({ type: "write" }).catch((error: unknown) => error);

    expect(failure).toBeInstanceOf(RuntimePortFailure);
    expect(failure).toMatchObject({
      kind: "runtime-port-failure",
      name: "RuntimePortFailure",
      code,
      message: code,
      diagnostic
    });
    expect(transportAttemptCount()).toBe(1);
  });

  it("installs a known rejection Snapshot before rejecting the write call", async () => {
    const events: string[] = [];
    const failure = await installAndUnwrapRuntimeWriteResponse(
      Promise.resolve({
        ok: false as const,
        code: "bookmark-not-found",
        tree: { revision: "fresh-rejection" }
      }),
      async (tree) => {
        events.push(`installed:${tree.revision}`);
      }
    ).catch((error: unknown) => {
      events.push("settled");
      return error;
    });

    expect(failure).toMatchObject({ message: "bookmark-not-found" });
    expect(events).toEqual(["installed:fresh-rejection", "settled"]);
  });

  it.each([
    {
      name: "a no-Snapshot domain outcome",
      createResponse: () => Promise.resolve({
        ok: false as const,
        code: "plan-snapshot-unavailable"
      }),
      message: "plan-snapshot-unavailable"
    },
    {
      name: "a RuntimePortFailure",
      createResponse: () => Promise.reject(
        new RuntimePortFailure("runtime-last-error", "port disconnected")
      ),
      message: "runtime-last-error"
    }
  ])("leaves Snapshot recovery to the Workspace after rejecting $name", async ({ createResponse, message }) => {
    const events: string[] = [];
    const failure = await installAndUnwrapRuntimeWriteResponse(
      createResponse(),
      async () => {
        events.push("installed");
      }
    ).catch((error: unknown) => {
      events.push("settled");
      return error;
    });

    expect(failure).toMatchObject({ message });
    expect(events).toEqual(["settled"]);
  });
});

type MemoryChromiumRuntimeScenario =
  | Readonly<{ status: "unavailable" }>
  | Readonly<{ status: "response"; value: unknown; lastError?: string }>;

function memoryChromiumRuntime(scenario: MemoryChromiumRuntimeScenario) {
  let transportAttempts = 0;
  const runtime: ChromiumRuntimeDependency | undefined = scenario.status === "unavailable"
    ? undefined
    : {
        sendMessage(_message, complete) {
          complete(scenario.value);
        },
        get lastError() {
          return scenario.lastError === undefined
            ? undefined
            : { message: scenario.lastError };
        }
      };
  const transport = createChromiumRuntimeMessageTransport(() => {
    transportAttempts += 1;
    return runtime;
  });
  return {
    client: createRuntimeMessageClient(transport),
    transportAttemptCount: () => transportAttempts
  };
}
