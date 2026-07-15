import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import {
  SUPPORT_DIAGNOSTICS_MAX_BYTES,
  SUPPORT_DIAGNOSTICS_MAX_EVENTS,
  createSupportDiagnosticsRing,
  prepareSupportBundle,
  type SupportDiagnosticEventInput
} from "../../../src/diagnostics/supportDiagnostics";
import { extensionOriginWorkspaceBrowserArtifacts } from "../../../src/internalTracer/internalMoveTracerArtifact";
import type { ProviderConfigurationView } from "../../../src/provider/providerConfiguration";
import type { TabFolioStorageCapabilityView } from "../../../src/storage/tabFolioStorageCoordinator";

describe("A21 local support diagnostics", () => {
  it("keeps a memory-only FIFO ring bounded by event count and bytes", () => {
    const ring = createSupportDiagnosticsRing({ maxEvents: 3, maxBytes: 10_000 });

    for (let index = 1; index <= 4; index += 1) {
      expect(ring.record({ kind: "boundary-failure", code: `stable-code-${index}` }).ok).toBe(true);
    }

    expect(ring.snapshot().map((event) => event.sequence)).toEqual([2, 3, 4]);
    expect(ring.snapshot().map((event) => event.code)).toEqual(["stable-code-2", "stable-code-3", "stable-code-4"]);

    const byteBounded = createSupportDiagnosticsRing({ maxEvents: 200, maxBytes: 240 });
    for (let index = 0; index < 20; index += 1) {
      byteBounded.record({
        kind: "capability-state",
        build: { extensionVersion: "0.1.0", buildId: `tabfolio-0.1.0-${index}` },
        capability: { name: "runtime", state: "available" }
      });
    }
    expect(byteBounded.byteLength()).toBeLessThanOrEqual(240);
    expect(byteBounded.snapshot()[0]?.sequence).toBeGreaterThan(1);

    const restarted = createSupportDiagnosticsRing();
    expect(restarted.snapshot()).toEqual([]);
  });

  it("rejects prohibited diagnostic canaries at construction and omits them from exact exported bytes", () => {
    const ring = createSupportDiagnosticsRing();
    const prohibited: readonly SupportDiagnosticEventInput[] = [
      { kind: "boundary-failure", code: "Runtime RAW_RUNTIME_CANARY stack" } as SupportDiagnosticEventInput,
      { kind: "capability-state", code: "https://provider-origin-canary.example" } as SupportDiagnosticEventInput,
      { kind: "provider-state", code: "sk-secret-canary" } as SupportDiagnosticEventInput,
      { kind: "transfer-state", counts: { bookmarkNodes: 1 }, nativeId: "NATIVE_ID_CANARY" } as SupportDiagnosticEventInput & Record<string, unknown>,
      { kind: "queue-state", query: "SEARCH_QUERY_CANARY" } as SupportDiagnosticEventInput & Record<string, unknown>,
      { kind: "recovery-summary", recoveryFacts: "RECOVERY_PAYLOAD_CANARY" } as SupportDiagnosticEventInput & Record<string, unknown>,
      { kind: "capability-state", importSource: "RAW_IMPORT_SOURCE_CANARY" } as SupportDiagnosticEventInput & Record<string, unknown>,
      { kind: "boundary-failure", rawException: "Error: SNAPSHOT_URL_CANARY https://secret.example/path" } as SupportDiagnosticEventInput & Record<string, unknown>
    ];

    for (const event of prohibited) {
      expect(ring.record(event)).toEqual({ ok: false, code: "diagnostic-event-rejected" });
    }
    expect(ring.record({
      kind: "provider-state",
      capability: { name: "provider", state: "configured" },
      counts: { events: 1 }
    }).ok).toBe(true);

    const provider: ProviderConfigurationView = {
      status: "configured",
      origin: "https://provider-origin-canary.example",
      endpointBase: "https://provider-origin-canary.example/v1",
      model: "secret-model-canary",
      credentialPresent: true,
      review: "reviewed",
      enabled: true,
      permission: "granted"
    };
    const storage: TabFolioStorageCapabilityView = {
      preferences: { status: "available", revision: 7 },
      categoryMetadata: { status: "corrupt", resetRequired: true, enrichment: "unavailable" },
      migrationLedger: { status: "incompatible", resetRequired: true, storedSchemaVersion: 999 }
    };

    const prepared = prepareSupportBundle({
      ring,
      build: { browserFamily: "chromium", extensionVersion: "0.1.0", buildId: "tabfolio-0.1.0-chromium" },
      provider,
      storage,
      recovery: { status: "available", counts: { active: 1, completed: 2, failed: 3 } }
    });
    const exported = prepared.downloadJson;

    expect(prepared.previewJson).toBe(prepared.downloadJson);
    expect(prepared.exactPreview).toBe(true);
    const parsed = JSON.parse(prepared.previewJson);
    expect(parsed).toMatchObject({
      kind: "tabfolio-support-bundle",
      generatedBy: "explicit-extension-origin-command",
      attachments: [],
      network: { generation: false, download: false },
      capabilities: {
        provider: { status: "configured", configured: true, permission: "granted" },
        recovery: { status: "available", counts: { active: 1, completed: 2, failed: 3 } }
      },
      diagnostics: {
        maxEvents: SUPPORT_DIAGNOSTICS_MAX_EVENTS,
        maxBytes: SUPPORT_DIAGNOSTICS_MAX_BYTES,
        eventCount: 1
      }
    });
    expect(Object.keys(parsed.capabilities.provider).sort()).toEqual(["configured", "permission", "status"]);
    for (const forbidden of [
      "RAW_RUNTIME_CANARY",
      "provider-origin-canary",
      "secret-model-canary",
      "sk-secret-canary",
      "NATIVE_ID_CANARY",
      "SEARCH_QUERY_CANARY",
      "RECOVERY_PAYLOAD_CANARY",
      "RAW_IMPORT_SOURCE_CANARY",
      "SNAPSHOT_URL_CANARY",
      "999",
      "revision",
      "credentialPresent",
      "reviewed",
      "enabled"
    ]) {
      expect(exported).not.toContain(forbidden);
    }

    const invalidRecovery = prepareSupportBundle({
      ring,
      build: { browserFamily: "chromium", extensionVersion: "0.1.0", buildId: "tabfolio-0.1.0-chromium" },
      recovery: {
        status: "available",
        counts: { active: 1, bookmarkNodes: 99 }
      } as any
    });
    expect(JSON.parse(invalidRecovery.downloadJson).capabilities.recovery).toEqual({ status: "unavailable" });
    expect(invalidRecovery.downloadJson).not.toContain("bookmarkNodes");
    expect(invalidRecovery.downloadJson).not.toContain("99");
  });

  it("release artifacts declare no diagnostics permission, telemetry identity, or analytics dependency", () => {
    for (const artifact of Object.values(extensionOriginWorkspaceBrowserArtifacts)) {
      const permissions = artifact.manifest.permissions;
      expect(permissions).toEqual(expect.any(Array));
      expect(permissions).not.toContain("diagnostics");
      expect(permissions).not.toContain("identity");
      expect(artifact.manifest).not.toHaveProperty("externally_connectable");
    }

    const packageJson = JSON.parse(readFileSync(new URL("../../../package.json", import.meta.url), "utf8")) as {
      dependencies?: Record<string, string>;
      devDependencies?: Record<string, string>;
    };
    const dependencyNames = [
      ...Object.keys(packageJson.dependencies ?? {}),
      ...Object.keys(packageJson.devDependencies ?? {})
    ];
    expect(dependencyNames.filter((name) => /analytics|telemetry|sentry|crash|posthog|datadog/i.test(name))).toEqual([]);
  });
});