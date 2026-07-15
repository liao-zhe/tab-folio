import { readFileSync } from "node:fs";

const content = readFileSync(new URL("../src/floating/content.ts", import.meta.url), "utf8");
const css = readFileSync(new URL("../public/assets/content.css", import.meta.url), "utf8");
const search = readFileSync(new URL("../src/ai/search.ts", import.meta.url), "utf8");

const checks = [
  {
    name: "AI Search has a separate action-dock entry",
    pass: content.includes('data-tabfolio-action="ai-search"') && content.includes('AI Search')
  },
  {
    name: "top keyword search remains local and separate from AI Search",
    pass: content.includes('name="tabfolio-search"') && content.includes('restoreSearchFocus(host, selectionStart, selectionEnd)') && !content.includes('name === "tabfolio-search" && runAISearch')
  },
  {
    name: "AI Search has its own query and follow-up inputs",
    pass: content.includes('name="tabfolio-ai-search-query"') && content.includes('name="tabfolio-ai-search-followup"')
  },
  {
    name: "AI Search sends compact bookmark metadata only",
    pass: content.includes('task: "tabfolio-ai-search"') && content.includes('title: bookmark.title') && content.includes('domain: bookmark.domain') && content.includes('path: bookmark.path') && !content.includes('document.body.innerText') && !content.includes('chrome.history') && !content.includes('cookies')
  },
  {
    name: "Web Suggestions are labeled unsaved and unverified",
    pass: content.includes('Web suggestions - unsaved and unverified') && search.includes('unverified: true') && search.includes('unsaved: true')
  },
  {
    name: "Web Suggestion save uses native bookmark save command",
    pass: content.includes('data-tabfolio-action="ai-search-save-suggestion"') && content.includes('type: "tabfolio:save-bookmark-to-category"')
  },
  {
    name: "AI Search validates AI candidates in a pure workflow",
    pass: search.includes('runAISearchWorkflow') && search.includes('candidatesFromProviderResponse') && search.includes('isOpenableUrl')
  },
  {
    name: "AI Search styles support rows, states, and responsive layout",
    pass: css.includes('/* AI Search */') && css.includes('.tabfolio-ai-search-row') && css.includes('@container tabfolio-float (max-width: 680px)')
  }
];

const failed = checks.filter((check) => !check.pass);
for (const check of checks) console.log((check.pass ? "PASS" : "FAIL") + " " + check.name);
if (failed.length > 0) process.exitCode = 1;
