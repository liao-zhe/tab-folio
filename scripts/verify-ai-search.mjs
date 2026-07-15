import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import vm from "node:vm";
import ts from "typescript";

function loadTsModule(path) {
  const source = readFileSync(new URL(path, import.meta.url), "utf8");
  const transpiled = ts.transpileModule(source, {
    compilerOptions: {
      module: ts.ModuleKind.CommonJS,
      target: ts.ScriptTarget.ES2020
    }
  }).outputText;

  const module = { exports: {} };
  const context = vm.createContext({ exports: module.exports, module, URL, console });
  vm.runInContext(transpiled, context);
  return module.exports;
}

const {
  runAISearchWorkflow,
  parseAISearchContent,
  buildAISearchSessionContext
} = loadTsModule("../src/ai/search.ts");

const bookmarks = [
  {
    id: "douyin",
    title: "Douyin Creator Dashboard",
    url: "https://creator.douyin.com/",
    domain: "creator.douyin.com",
    categoryId: "tools",
    categoryLabel: "Tools",
    path: ["Bookmarks Bar", "Tools", "Douyin Creator Dashboard"],
    nativeOrder: 1
  },
  {
    id: "douyin-home",
    title: "Douyin Short Video",
    url: "https://www.douyin.com/",
    domain: "douyin.com",
    categoryId: "fun",
    categoryLabel: "Entertainment",
    path: ["Bookmarks Bar", "Entertainment", "Douyin Short Video"],
    nativeOrder: 2
  },
  {
    id: "figma",
    title: "Figma Community Icons",
    url: "https://www.figma.com/community/icons",
    domain: "figma.com",
    categoryId: "design",
    categoryLabel: "Design Resources",
    path: ["Bookmarks Bar", "Design Resources", "Figma Community Icons"],
    nativeOrder: 3
  },
  {
    id: "mdn",
    title: "MDN Web Docs",
    url: "https://developer.mozilla.org/",
    domain: "developer.mozilla.org",
    categoryId: "dev",
    categoryLabel: "Development",
    path: ["Bookmarks Bar", "Development", "MDN Web Docs"],
    nativeOrder: 4
  },
  {
    id: "react",
    title: "React Docs",
    url: "https://react.dev/",
    domain: "react.dev",
    categoryId: "dev",
    categoryLabel: "Development",
    path: ["Bookmarks Bar", "Development", "React Docs"],
    nativeOrder: 5
  },
  {
    id: "vue",
    title: "Vue Docs",
    url: "https://vuejs.org/",
    domain: "vuejs.org",
    categoryId: "dev",
    categoryLabel: "Development",
    path: ["Bookmarks Bar", "Development", "Vue Docs"],
    nativeOrder: 6
  }
];

{
  const result = runAISearchWorkflow({ query: "douyin", bookmarks, activeCategoryId: "tools" });
  assert.equal(result.status, "local");
  assert.equal(result.candidates[0].kind, "bookmark");
  assert.equal(result.candidates[0].bookmarkId, "douyin");
  assert.ok(result.candidates.length <= 5);
  assert.equal(result.session.query, "douyin");
}

{
  const result = runAISearchWorkflow({ query: "docs", bookmarks, activeCategoryId: "dev" });
  assert.equal(result.candidates[0].kind, "bookmark");
  assert.equal(result.candidates[0].categoryId, "dev");
  assert.ok(result.candidates.length <= 5);
}

{
  const ai = {
    mode: "search_all",
    answer: "Found saved bookmarks and a suggestion.",
    bookmarkResults: [
      { bookmarkId: "missing", confidence: 0.99, reason: "Invented id" },
      { bookmarkId: "figma", confidence: 0.91, reason: "Design resource" },
      { bookmarkId: "figma", confidence: 0.9, reason: "Duplicate" }
    ],
    webSuggestions: [
      { title: "Dribbble", url: "https://dribbble.com/", confidence: 0.7, reason: "Design inspiration" },
      { title: "Bad", url: "javascript:alert(1)", confidence: 0.9, reason: "Invalid" }
    ]
  };
  const result = runAISearchWorkflow({ query: "design icons", bookmarks, preferAI: true, aiResponse: ai });
  assert.equal(result.status, "ai");
  assert.equal(result.candidates.length, 2);
  assert.equal(result.candidates[0].kind, "bookmark");
  assert.equal(result.candidates[0].bookmarkId, "figma");
  assert.equal(result.candidates[0].url, "https://www.figma.com/community/icons");
  assert.equal(result.candidates[1].kind, "web");
  assert.equal(result.candidates[1].unverified, true);
  assert.equal(result.candidates[1].unsaved, true);
}

{
  const parsed = parseAISearchContent('~~~json\n{"bookmarkResults":[{"bookmarkId":"mdn"}],"webSuggestions":[]}\n~~~');
  assert.equal(parsed.bookmarkResults[0].bookmarkId, "mdn");
}

{
  const result = runAISearchWorkflow({ query: "react docs", bookmarks, preferAI: true, aiResponse: "not json" });
  assert.equal(result.status, "fallback");
  assert.equal(result.candidates[0].kind, "bookmark");
  assert.equal(result.candidates[0].bookmarkId, "react");
  assert.ok(result.fallbackReason);
}

{
  const first = runAISearchWorkflow({ query: "douyin", bookmarks });
  const refined = runAISearchWorkflow({ query: "not that one", bookmarks, previousSession: first.session });
  assert.equal(refined.mode, "refine_previous");
  assert.equal(refined.candidates[0].kind, "bookmark");
  assert.notEqual(refined.candidates[0].bookmarkId, first.candidates[0].bookmarkId);
}

{
  const result = runAISearchWorkflow({
    query: "external design sites",
    bookmarks,
    preferAI: true,
    aiResponse: {
      bookmarkResults: [],
      webSuggestions: [
        { title: "Awwwards", url: "https://www.awwwards.com/", reason: "External design gallery" }
      ]
    }
  });
  assert.equal(result.status, "ai");
  assert.equal(result.candidates[0].kind, "web");
  assert.equal(result.candidates[0].domain, "awwwards.com");
}

{
  const result = runAISearchWorkflow({ query: "zzzz-no-match", bookmarks });
  assert.equal(result.status, "no-match");
  assert.equal(result.candidates.length, 0);
}

{
  const result = runAISearchWorkflow({ query: "docs", bookmarks });
  const context = buildAISearchSessionContext(result.session);
  assert.ok(context.previousCandidates.length <= 5);
  assert.equal(context.previousQuery, "docs");
}

console.log("PASS AI Search workflow verification");
