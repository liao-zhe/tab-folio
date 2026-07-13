export type RuntimePortFailureCode =
  | "runtime-unavailable"
  | "runtime-last-error"
  | "empty-response"
  | "protocol-incompatible"
  | "extension-context-invalidated"
  | "port-disconnected"
  | "invalid-response";

export class RuntimePortFailure extends Error {
  readonly kind = "runtime-port-failure";
  readonly name = "RuntimePortFailure";

  constructor(
    readonly code: RuntimePortFailureCode,
    readonly diagnostic?: string
  ) {
    super(code);
  }
}

export class RuntimeOperationFailure<TCode extends string = string> extends Error {
  readonly kind = "runtime-operation-failure";
  readonly name = "RuntimeOperationFailure";

  constructor(readonly code: TCode) {
    super(code);
  }
}

export type RuntimeMessageTransportResult =
  | Readonly<{ status: "response"; value: unknown }>
  | Readonly<{ status: "unavailable" }>
  | Readonly<{ status: "last-error"; message: string }>;

export type RuntimeMessageTransport = Readonly<{
  dispatch(
    message: unknown,
    complete: (result: RuntimeMessageTransportResult) => void
  ): void;
}>;

export type RuntimeMessageClient = Readonly<{
  send<TResponse>(message: unknown): Promise<TResponse>;
}>;

export type RuntimeWriteResponse<TData, TSnapshot, TCode extends string = string> =
  | Readonly<{ ok: true; data: TData }>
  | Readonly<{ ok: false; code: TCode; tree?: TSnapshot }>;

export async function installAndUnwrapRuntimeWriteResponse<
  TData,
  TSnapshot,
  TCode extends string
>(
  response:
    | RuntimeWriteResponse<TData, TSnapshot, TCode>
    | PromiseLike<RuntimeWriteResponse<TData, TSnapshot, TCode>>,
  installSnapshot: (snapshot: TSnapshot) => void | Promise<void>
): Promise<TData> {
  const settled = await response;
  if (settled.ok) return settled.data;
  if (settled.tree !== undefined) {
    await installSnapshot(settled.tree);
  }
  throw new RuntimeOperationFailure(settled.code);
}

export function createRuntimeMessageClient(
  transport: RuntimeMessageTransport
): RuntimeMessageClient {
  return {
    send<TResponse>(message: unknown) {
      return new Promise<TResponse>((resolve, reject) => {
        try {
          transport.dispatch(message, (result) => {
            if (result.status === "unavailable") {
              reject(
                new RuntimePortFailure(
                  "runtime-unavailable",
                  "Extension runtime is unavailable"
                )
              );
              return;
            }
            if (result.status === "last-error") {
              reject(new RuntimePortFailure("runtime-last-error", result.message));
              return;
            }
            if (result.value === undefined) {
              reject(new RuntimePortFailure("empty-response", "Empty extension response"));
              return;
            }
            resolve(result.value as TResponse);
          });
        } catch (error) {
          reject(
            new RuntimePortFailure(
              "runtime-last-error",
              error instanceof Error ? error.message : String(error)
            )
          );
        }
      });
    }
  };
}

export type ChromiumRuntimeDependency = Readonly<{
  sendMessage(message: unknown, callback: (response: unknown) => void): void;
  readonly lastError?: Readonly<{ message?: string }>;
}>;

export function createChromiumRuntimeMessageTransport(
  getRuntime: () => ChromiumRuntimeDependency | undefined = getChromiumRuntime
): RuntimeMessageTransport {
  return {
    dispatch(message, complete) {
      const runtime = getRuntime();
      if (!runtime) {
        complete({ status: "unavailable" });
        return;
      }
      runtime.sendMessage(message, (response) => {
        const error = runtime.lastError;
        if (error) {
          complete({
            status: "last-error",
            message: error.message ?? "Unknown extension runtime error"
          });
          return;
        }
        complete({ status: "response", value: response });
      });
    }
  };
}

function getChromiumRuntime(): ChromiumRuntimeDependency | undefined {
  const runtime = globalThis.chrome?.runtime;
  if (!runtime?.sendMessage) return undefined;
  return {
    sendMessage(message, callback) {
      runtime.sendMessage(message, callback);
    },
    get lastError() {
      return runtime.lastError;
    }
  };
}
