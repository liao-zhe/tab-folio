import type {
  ClassificationProvider,
  ClassificationProviderBatchResult,
  ClassificationProviderCommand,
  ClassificationProviderFallbackCode,
  ClassificationProviderProposal
} from "../classification/classificationPreview";
import {
  executeProviderJsonRequest,
  type ProviderConfigurationCommandFailureCode,
  type ProviderConfigurationService,
  type ProviderFetch,
  type ProviderTransportFailureCode
} from "./providerConfiguration";

const PROVIDER_CLASSIFICATION_REQUEST_TIMEOUT_MS = 25_000;
const PROVIDER_CLASSIFICATION_ENDPOINT_PATH = "chat/completions";

type BackgroundClassificationProviderInput = Readonly<{
  service: Pick<ProviderConfigurationService, "readExecutionConfiguration">;
  fetch?: ProviderFetch;
  endpointPath?: string;
  requestTimeoutMs?: number;
}>;

type ProviderFailureCode = ProviderConfigurationCommandFailureCode | ProviderTransportFailureCode;

export function createBackgroundClassificationProvider({
  service,
  fetch = globalThis.fetch.bind(globalThis),
  endpointPath = PROVIDER_CLASSIFICATION_ENDPOINT_PATH,
  requestTimeoutMs = PROVIDER_CLASSIFICATION_REQUEST_TIMEOUT_MS
}: BackgroundClassificationProviderInput): ClassificationProvider {
  return {
    async classify(command): Promise<ClassificationProviderBatchResult> {
      const execution = await service.readExecutionConfiguration();
      if (!execution.ok) return { status: "unavailable", code: mapProviderFailure(execution.code) };
      const response = await executeProviderJsonRequest({
        service,
        fetch,
        endpointPath,
        body: createProviderClassificationRequest(execution.value.model, command),
        timeoutMs: requestTimeoutMs,
        signal: command.signal
      });
      if (response.status === "unavailable") {
        return { status: "unavailable", code: mapProviderFailure(response.code) };
      }
      return decodeProviderClassificationResponse(response.value);
    }
  };
}

export function createProviderClassificationRequest(model: string, command: ClassificationProviderCommand): unknown {
  return {
    model,
    temperature: 0,
    response_format: { type: "json_object" },
    messages: [
      {
        role: "system",
        content: [
          "Classify each bookmark into exactly one allowed destination.",
          "Return strict JSON with a proposals array.",
          "Each proposal must include itemId, destination, optional reason, and optional confidence.",
          "Use only the provided opaque item ids and allowed folder ids."
        ].join(" ")
      },
      {
        role: "user",
        content: JSON.stringify({
          items: command.items.map((item) => ({
            id: item.id,
            title: item.title,
            ...(item.url === undefined ? {} : { url: item.url }),
            ancestorPath: [...item.ancestorPath]
          })),
          categories: command.categories.map((category) => ({
            folderId: category.folderId,
            title: category.title,
            ...(category.description === undefined ? {} : { description: category.description }),
            ...(category.keywords === undefined ? {} : { keywords: [...category.keywords] })
          })),
          allowedDestinations: command.allowedDestinations.map((destination) => ({ ...destination }))
        })
      }
    ]
  };
}

function decodeProviderClassificationResponse(input: unknown): ClassificationProviderBatchResult {
  const payload = extractProviderClassificationPayload(input);
  if (!isRecord(payload) || !Array.isArray(payload.proposals)) {
    return { status: "unavailable", code: "provider-response-invalid" };
  }
  return {
    status: "available",
    proposals: payload.proposals as readonly ClassificationProviderProposal[]
  };
}

function extractProviderClassificationPayload(input: unknown): unknown {
  if (isRecord(input) && Array.isArray(input.proposals)) return input;
  if (!isRecord(input) || !Array.isArray(input.choices)) return undefined;
  const first = input.choices[0];
  if (!isRecord(first) || !isRecord(first.message) || typeof first.message.content !== "string") return undefined;
  try {
    return JSON.parse(first.message.content) as unknown;
  } catch {
    return undefined;
  }
}

function mapProviderFailure(code: ProviderFailureCode): ClassificationProviderFallbackCode {
  if (code === "provider-timeout") return "provider-request-timeout";
  if (code === "provider-cancelled") return "provider-cancelled";
  if (code === "provider-response-malformed") return "provider-response-invalid";
  if (code === "provider-permission-required" || code === "provider-permission-denied" || code === "provider-review-required") {
    return "provider-permission-required";
  }
  if (
    code === "provider-not-configured"
    || code === "provider-origin-invalid"
    || code === "provider-credential-required"
    || code === "provider-credential-invalid"
    || code === "provider-origin-replacement-requires-credential"
  ) {
    return "provider-not-configured";
  }
  if (
    code === "provider-storage-unavailable"
    || code === "provider-configuration-corrupt"
    || code === "provider-configuration-incompatible"
  ) {
    return "provider-unavailable";
  }
  return "provider-request-failed";
}

function isRecord(input: unknown): input is Record<string, unknown> {
  return typeof input === "object" && input !== null;
}
