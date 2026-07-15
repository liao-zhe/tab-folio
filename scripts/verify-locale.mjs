import { readFileSync } from "node:fs";

const content = readFileSync(new URL("../src/floating/content.ts", import.meta.url), "utf8");
const css = readFileSync(new URL("../public/assets/content.css", import.meta.url), "utf8");

const checks = [
  {
    name: "floating window defaults to Simplified Chinese",
    pass: content.includes('locale: "zh-CN"') && content.includes('const localeStorageKey = "tabfolio.locale"')
  },
  {
    name: "language can be toggled and persisted",
    pass: content.includes('data-tabfolio-action="toggle-locale"') && content.includes('async function saveLocale') && content.includes('async function loadLocale')
  },
  {
    name: "AI Search text is routed through translations",
    pass: content.includes('aiSearchTitle: "AI 搜索"') && content.includes('aiSearchTitle: "AI Search"') && content.includes('tr(state, "aiSearchButton")')
  },
  {
    name: "AI Search prompt follows the selected language",
    pass: content.includes('aiSearchSystemPrompt(locale)') && content.includes('aiSearchPromptLanguage')
  },
  {
    name: "footer tool labels are localized",
    pass: content.includes('tr(state, "dockImport")') && content.includes('tr(state, "dockAISearch")') && content.includes('tr(state, "footerHint")')
  },
  {
    name: "language switch has visible styling",
    pass: css.includes('.tabfolio-language-toggle') && css.includes('.tabfolio-locale-field')
  }
];

const failed = checks.filter((check) => !check.pass);
for (const check of checks) console.log((check.pass ? "PASS" : "FAIL") + " " + check.name);
if (failed.length > 0) process.exitCode = 1;
