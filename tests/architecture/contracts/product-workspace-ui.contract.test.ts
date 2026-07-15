import { describe, expect, it } from "vitest";
import { renderProductWorkspace } from "../../../src/floating/productWorkspacePage";

describe("Product Workspace UI shell", () => {
  it("renders AI Search, AI Organize, and AI Provider settings panels from the product entry", () => {
    expect(render("ai-search")).toContain("AI 搜索");
    expect(render("ai-search")).toContain("tabfolio-ai-search-query");
    expect(render("ai-organize")).toContain("AI 整理");
    expect(render("ai-organize")).toContain("ai-organize-generate");
    expect(render("settings")).toContain("设置 / AI Provider");
    expect(render("settings")).toContain("tabfolio-provider-endpoint");
    expect(render("settings")).toContain("optional host permissions: https://*/* 与 http://*/*");
  });

  it("keeps the AI tools visible in the production action dock", () => {
    const html = render("none");
    expect(html).toContain("AI搜索");
    expect(html).toContain("AI整理");
    expect(html).toContain("data-tabfolio-action=\"settings\"");
  });
});

function render(tool: "none" | "ai-search" | "ai-organize" | "settings"): string {
  const state: Parameters<typeof renderProductWorkspace>[0] = {
    workspaceState: { status: "unavailable" },
    categoryId: "all",
    query: "",
    selected: new Set<string>(),
    tool,
    importText: "",
    status: "testing",
    providerForm: {
      endpointBase: "https://api.example.com/v1/",
      model: "gpt-4o-mini",
      credential: "",
      clearCredential: false
    },
    providerMessage: "Provider test state",
    aiSearchQuery: "",
    aiSearchFollowUp: "",
    aiSearchMessage: "AI search test state",
    aiMessage: "AI organize test state"
  };
  return renderProductWorkspace(state);
}