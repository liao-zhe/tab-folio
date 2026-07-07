import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import ts from "typescript";

const source = readFileSync(new URL("../src/bookmarks/nativeCategoryModel.ts", import.meta.url), "utf8");
const { outputText } = ts.transpileModule(source, {
  compilerOptions: {
    module: ts.ModuleKind.ES2020,
    target: ts.ScriptTarget.ES2020
  }
});
const moduleUrl = `data:text/javascript;base64,${Buffer.from(outputText).toString("base64")}`;
const { buildNativeCategoryModel } = await import(moduleUrl);

const tree = [
  {
    id: "root",
    title: "",
    children: [
      {
        id: "bar",
        title: "Bookmarks Bar",
        children: [
          {
            id: "dev-folder",
            title: "Dev",
            children: [
              { id: "github", parentId: "dev-folder", title: "GitHub", url: "https://github.com/" },
              {
                id: "nested-docs",
                parentId: "dev-folder",
                title: "Nested Docs",
                children: [
                  { id: "mdn", parentId: "nested-docs", title: "MDN", url: "https://developer.mozilla.org/" }
                ]
              }
            ]
          },
          {
            id: "design-folder",
            title: "Design",
            children: [{ id: "figma", parentId: "design-folder", title: "Figma", url: "https://figma.com/" }]
          },
          { id: "loose-bar", parentId: "bar", title: "Loose on bar", url: "https://example.com/" }
        ]
      },
      {
        id: "other",
        title: "Other Bookmarks",
        children: [
          {
            id: "deep-source",
            title: "Deep Source",
            children: [{ id: "other-item", parentId: "deep-source", title: "Other item", url: "https://other.example/" }]
          }
        ]
      }
    ]
  }
];

const model = buildNativeCategoryModel(tree);

assert.equal(model.bookmarksBarId, "bar");
const chineseTree = JSON.parse(JSON.stringify(tree));
chineseTree[0].children[0].title = "\u4e66\u7b7e\u680f";
assert.equal(buildNativeCategoryModel(chineseTree).bookmarksBarId, "bar", "localized Chinese bookmarks bar is recognized");
assert.deepEqual(
  model.categories.map((category) => ({ id: category.id, label: category.label, folderId: category.folderId })),
  [
    { id: "dev-folder", label: "Dev", folderId: "dev-folder" },
    { id: "design-folder", label: "Design", folderId: "design-folder" }
  ],
  "only first-level bookmarks bar folders become Category Folders"
);
assert.ok(model.categories.every((category) => category.id !== "all"), "All Bookmarks View is aggregate-only, not a Category Folder");

const itemCategories = Object.fromEntries(model.items.map((item) => [item.id, item.categoryId]));
assert.equal(itemCategories.github, "dev-folder", "direct bookmarks inherit their Category Folder");
assert.equal(itemCategories.mdn, "dev-folder", "nested bookmarks inherit their first-level Category Folder");
assert.equal(itemCategories.figma, "design-folder", "second Category Folder is preserved");
assert.equal(itemCategories["loose-bar"], "all", "loose bookmarks on the bar remain visible only in All Bookmarks View");
assert.equal(itemCategories["other-item"], "all", "other roots do not become categories");
assert.equal(model.items.length, 5, "All Bookmarks View can aggregate every visible bookmark");

console.log("native category model derives Category Folders from the bookmarks bar");
