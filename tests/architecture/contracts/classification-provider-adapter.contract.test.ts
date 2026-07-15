import { describe, expect, it, vi } from "vitest";
import type { ClassificationProviderCommand } from "../../../src/classification/classificationPreview";
import { createBackgroundClassificationProvider } from "../../../src/provider/classificationProvider";
import {
  createProviderConfigurationService,
  providerOriginPermissionPattern,
  type ProviderHostPermissionController
} from "../../../src/provider/providerConfiguration";
import type { TabFolioLocalStorageArea } from "../../../src/storage/tabFolioStorageCoordinator";

type ProviderRequestBody = Readonly<{
  model: string;
  temperature: number;
  messages: readonly Readonly<{ role: string; content: string }>[];
}>;

describe("A15 Background Classification Provider adapter", () => {
  it("sends a minimal OpenAI-compatible classification request and decodes valid proposals", async () => {
    const service = await configuredService(["https://api.example.com"]);
    const fetch = vi.fn(async (_url: RequestInfo | URL, init?: RequestInit) => {
      const body = JSON.parse(String(init?.body)) as ProviderRequestBody;
      const user = body.messages.find((message) => message.role === "user");
      expect(user).toBeDefined();
      const payload = JSON.parse(user?.content ?? "{}");

      expect(body.model).toBe("mimo");
      expect(body.temperature).toBe(0);
      expect(payload).toEqual({
        items: [{
          id: "opaque-1",
          title: "Design handbook",
          url: { origin: "https://example.com", pathname: "/private/path" },
          ancestorPath: ["Root", "Reading"]
        }],
        categories: [{
          folderId: "cat-design",
          title: "Design",
          description: "Design references",
          keywords: ["figma", "design"]
        }],
        allowedDestinations: [
          { type: "category-folder", folderId: "cat-design" },
          { type: "uncategorized" }
        ]
      });
      const serialized = JSON.stringify(body);
      expect(serialized).not.toContain("native-secret-id");
      expect(serialized).not.toContain("query-secret");
      expect(serialized).not.toContain("fragment-secret");
      expect(serialized).not.toContain("cookie-canary");
      expect(serialized).not.toContain("history-canary");
      expect(serialized).not.toContain("sk-secret");
      expect(serialized).not.toContain("#3366ff");
      expect(serialized).not.toContain("code");

      return jsonResponse({
        choices: [{
          message: {
            content: JSON.stringify({
              proposals: [{
                itemId: "opaque-1",
                destination: { type: "category-folder", folderId: "cat-design" },
                reason: "provider chose design",
                confidence: 0.87
              }]
            })
          }
        }]
      });
    });
    const provider = createBackgroundClassificationProvider({ service, fetch });

    await expect(provider.classify(command())).resolves.toEqual({
      status: "available",
      proposals: [{
        itemId: "opaque-1",
        destination: { type: "category-folder", folderId: "cat-design" },
        reason: "provider chose design",
        confidence: 0.87
      }]
    });
    expect(fetch).toHaveBeenCalledOnce();
  });

  it("maps permission, timeout, cancellation, and malformed responses to sanitized Provider failures", async () => {
    const missingPermission = await configuredService([]);
    const blockedFetch = vi.fn(async () => jsonResponse({ proposals: [] }));
    const blocked = createBackgroundClassificationProvider({ service: missingPermission, fetch: blockedFetch });
    await expect(blocked.classify(command())).resolves.toEqual({ status: "unavailable", code: "provider-permission-required" });
    expect(blockedFetch).not.toHaveBeenCalled();

    const service = await configuredService(["https://api.example.com"]);
    const malformed = createBackgroundClassificationProvider({
      service,
      fetch: vi.fn(async () => jsonResponse({ choices: [{ message: { content: "not-json" } }] }))
    });
    await expect(malformed.classify(command())).resolves.toEqual({ status: "unavailable", code: "provider-response-invalid" });

    const timedOut = createBackgroundClassificationProvider({
      service,
      fetch: vi.fn(() => new Promise<Response>(() => undefined)),
      requestTimeoutMs: 1
    });
    await expect(timedOut.classify(command())).resolves.toEqual({ status: "unavailable", code: "provider-request-timeout" });

    const controller = new AbortController();
    controller.abort();
    const cancelled = createBackgroundClassificationProvider({
      service,
      fetch: vi.fn(async () => jsonResponse({ proposals: [] }))
    });
    await expect(cancelled.classify(command(controller.signal))).resolves.toEqual({ status: "unavailable", code: "provider-cancelled" });
  });
});

async function configuredService(grantedOrigins: readonly string[]) {
  const service = createProviderConfigurationService({ localStorage: memoryStorage(), permissions: memoryPermissions(grantedOrigins) });
  await service.save({
    endpointBase: "https://api.example.com/v1",
    model: "mimo",
    credential: { type: "replace", credential: "sk-secret" }
  });
  await service.markReviewed();
  await service.setEnabled(true);
  return service;
}

function command(signal = new AbortController().signal): ClassificationProviderCommand {
  return {
    items: [{
      id: "opaque-1",
      title: "Design handbook",
      url: { origin: "https://example.com", pathname: "/private/path" },
      ancestorPath: ["Root", "Reading"]
    }],
    categories: [{
      folderId: "cat-design",
      title: "Design",
      description: "Design references",
      keywords: ["figma", "design"]
    }],
    allowedDestinations: [
      { type: "category-folder", folderId: "cat-design" },
      { type: "uncategorized" }
    ],
    signal
  };
}

function jsonResponse(body: unknown): Response {
  return new Response(JSON.stringify(body), { status: 200, headers: { "Content-Type": "application/json" } });
}

function memoryStorage(initial: Record<string, unknown> = {}): TabFolioLocalStorageArea {
  const records = new Map(Object.entries(initial));
  return {
    async get(keys) {
      const requested = Array.isArray(keys) ? keys : [keys];
      return Object.fromEntries(requested.flatMap((key) => (
        records.has(key) ? [[key, records.get(key)]] : []
      )));
    },
    async set(items) {
      for (const [key, value] of Object.entries(items)) records.set(key, value);
    },
    async remove(keys) {
      for (const key of Array.isArray(keys) ? keys : [keys]) records.delete(key);
    }
  };
}

function memoryPermissions(initialOrigins: readonly string[] = []): ProviderHostPermissionController {
  const granted = new Set(initialOrigins);
  return {
    async contains(origin) { return granted.has(origin); },
    async request(origin) {
      granted.add(providerOriginPermissionPattern(origin).slice(0, -2));
      return true;
    },
    async remove(origin) { granted.delete(origin); }
  };
}
