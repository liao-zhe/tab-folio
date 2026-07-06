import { readFile } from "node:fs/promises";
import vm from "node:vm";

class FakeElement {
  constructor(tagName = "div") {
    this.tagName = tagName.toUpperCase();
    this.dataset = {};
    this.style = {};
    this.children = [];
    this.innerHTML = "";
  }

  appendChild(child) {
    this.children.push(child);
    return child;
  }

  addEventListener() {}
  querySelector() { return null; }
  querySelectorAll() { return []; }
  closest() { return null; }
  focus() {}
  setSelectionRange() {}
  setPointerCapture() {}
}

const documentElement = new FakeElement("html");
documentElement.clientWidth = 1280;
documentElement.clientHeight = 720;

const localStorageData = new Map();
const context = {
  console,
  URL,
  Element: FakeElement,
  HTMLElement: FakeElement,
  HTMLInputElement: FakeElement,
  HTMLSelectElement: FakeElement,
  HTMLTextAreaElement: FakeElement,
  AbortController,
  setTimeout,
  clearTimeout,
  location: { href: "https://example.com/page" },
  localStorage: {
    getItem(key) { return localStorageData.get(key) ?? null; },
    setItem(key, value) { localStorageData.set(key, String(value)); }
  },
  document: {
    title: "TabFolio reinject test",
    documentElement,
    createElement(tagName) { return new FakeElement(tagName); },
    elementFromPoint() { return null; },
    addEventListener() {}
  },
  addEventListener() {},
  open() {},
  innerWidth: 1280,
  innerHeight: 720
};
context.window = context;
context.globalThis = context;

const code = await readFile("dist/assets/content.js", "utf8");
const vmContext = vm.createContext(context);

try {
  vm.runInContext(code, vmContext, { filename: "content.js:first" });
  vm.runInContext(code, vmContext, { filename: "content.js:second" });
} catch (error) {
  if (error instanceof SyntaxError && /already been declared/.test(error.message)) {
    throw new Error(`content.js is not reinjection-safe: ${error.message}`);
  }
  throw error;
}

if (typeof context.__TABFOLIO_FLOATING_TOGGLE__ !== "function") {
  throw new Error("content.js did not install the floating window toggle");
}

console.log("content.js can be injected twice without global lexical redeclaration");
