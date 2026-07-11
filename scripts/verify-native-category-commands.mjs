import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import vm from "node:vm";
import ts from "typescript";

const tsModuleCache = new Map();

function loadTsModule(path) {
  const url = path instanceof URL ? path : new URL(path, import.meta.url);
  const cached = tsModuleCache.get(url.href);
  if (cached) return cached.exports;

  const source = readFileSync(url, "utf8");
  const transpiled = ts.transpileModule(source, {
    compilerOptions: {
      module: ts.ModuleKind.CommonJS,
      target: ts.ScriptTarget.ES2020
    }
  }).outputText;

  const module = { exports: {} };
  tsModuleCache.set(url.href, module);
  const context = vm.createContext({
    exports: module.exports,
    module,
    URL,
    require(specifier) {
      if (!specifier.startsWith(".")) throw new Error(`Unexpected require: ${specifier}`);
      const relativePath = specifier.endsWith(".ts") ? specifier : `${specifier}.ts`;
      return loadTsModule(new URL(relativePath, url));
    }
  });
  vm.runInContext(transpiled, context);
  return module.exports;
}

const {
  saveBookmarkToCategory,
  moveBookmarkToCategoryFolder,
  reorderBookmarkWithinParent,
  applyClassificationPreview,
  applyImportPreview
} = loadTsModule("../src/bookmarks/nativeBookmarkCommands.ts");

function clone(value) {
  return JSON.parse(JSON.stringify(value));
}

function findNode(nodes, id) {
  for (const node of nodes) {
    if (node.id === id) return node;
    const child = findNode(node.children ?? [], id);
    if (child) return child;
  }
  return undefined;
}

function removeNode(nodes, id) {
  for (const node of nodes) {
    const children = node.children ?? [];
    const index = children.findIndex((child) => child.id === id);
    if (index >= 0) return children.splice(index, 1)[0];
    const removed = removeNode(children, id);
    if (removed) return removed;
  }
  return undefined;
}

function createFakeApi(initialTree, options = {}) {
  const tree = clone(initialTree);
  let nextId = 1;
  const calls = {
    create: [],
    update: [],
    move: [],
    remove: [],
    treeReads: 0
  };

  return {
    calls,
    api: {
      async getTree() {
        calls.treeReads += 1;
        return clone(tree);
      },
      async create(input) {
        calls.create.push(input);
        const parent = findNode(tree, input.parentId);
        assert.ok(parent, "create parent exists");
        parent.children ??= [];
        const node = {
          id: `created-${nextId++}`,
          parentId: input.parentId,
          title: input.title,
          ...(input.url ? { url: input.url } : { children: [] })
        };
        parent.children.push(node);
        return clone(node);
      },
      async update(id, changes) {
        calls.update.push({ id, changes });
        const node = findNode(tree, id);
        assert.ok(node, "update node exists");
        Object.assign(node, changes);
        return clone(node);
      },
      async move(id, destination) {
        calls.move.push({ id, destination });
        if (options.failMoveIds?.includes(id)) throw new Error(`move failed for ${id}`);
        const node = removeNode(tree, id);
        assert.ok(node, "move node exists");
        const parent = findNode(tree, destination.parentId);
        assert.ok(parent, "move parent exists");
        parent.children ??= [];
        node.parentId = destination.parentId;
        if (typeof destination.index === "number") parent.children.splice(destination.index, 0, node);
        else parent.children.push(node);
        return clone(node);
      },
      async remove(id) {
        calls.remove.push(id);
        const node = removeNode(tree, id);
        assert.ok(node, "remove node exists");
        if ((node.children ?? []).length > 0) throw new Error("Cannot remove non-empty folder");
      }
    }
  };
}

function nativeTree() {
  return [
    {
      id: "root",
      title: "",
      children: [
        {
          id: "bar",
          title: "Bookmarks Bar",
          children: [
            {
              id: "dev",
              parentId: "bar",
              title: "Dev",
              children: [{ id: "github", parentId: "dev", title: "GitHub", url: "https://github.com/" }]
            },
            { id: "study", parentId: "bar", title: "Study", children: [] }
          ]
        },
        {
          id: "other",
          title: "Other Bookmarks",
          children: [
            {
              id: "deep",
              parentId: "other",
              title: "Deep",
              children: [{ id: "outside", parentId: "deep", title: "Outside", url: "https://outside.example/" }]
            }
          ]
        }
      ]
    }
  ];
}

{
  const fake = createFakeApi(nativeTree());
  const result = await saveBookmarkToCategory(fake.api, {
    categoryId: "dev",
    title: "New page",
    url: "https://new.example/#section"
  });
  assert.equal(result.status, "created");
  assert.deepEqual(clone(fake.calls.create), [{ parentId: "dev", title: "New page", url: "https://new.example/#section" }]);
  assert.equal(result.categoryId, "dev");
}

{
  const fake = createFakeApi(nativeTree());
  const result = await saveBookmarkToCategory(fake.api, {
    categoryId: "all",
    title: "Inbox page",
    url: "https://inbox.example/"
  });
  assert.equal(result.status, "created");
  assert.deepEqual(clone(fake.calls.create), [
    { parentId: "bar", title: "\u672a\u5206\u7c7b" },
    { parentId: "created-1", title: "Inbox page", url: "https://inbox.example/" }
  ]);
  assert.equal(result.categoryId, "created-1", "All Bookmarks View save falls back to the Uncategorized Folder");
}

{
  const fake = createFakeApi(nativeTree());
  const result = await saveBookmarkToCategory(fake.api, {
    categoryId: "dev",
    title: "GitHub again",
    url: "https://github.com/#readme"
  });
  assert.equal(result.status, "duplicate");
  assert.equal(result.bookmarkId, "github");
  assert.equal(fake.calls.create.length, 0, "duplicate URL saves do not create native bookmarks");
}

{
  const fake = createFakeApi(nativeTree());
  const result = await moveBookmarkToCategoryFolder(fake.api, { bookmarkId: "outside", categoryId: "dev" });
  assert.equal(result.status, "moved");
  assert.deepEqual(clone(fake.calls.move), [{ id: "outside", destination: { parentId: "dev" } }]);
  assert.equal(findNode(result.tree, "outside")?.parentId, "dev", "deep or other-root bookmarks can move into a Category Folder");
}

{
  const tree = nativeTree();
  findNode(tree, "dev").children.push({ id: "mdn", parentId: "dev", title: "MDN", url: "https://developer.mozilla.org/" });
  const fake = createFakeApi(tree);
  const result = await reorderBookmarkWithinParent(fake.api, { sourceBookmarkId: "mdn", targetBookmarkId: "github" });
  assert.equal(result.status, "moved");
  assert.deepEqual(clone(fake.calls.move), [{ id: "mdn", destination: { parentId: "dev", index: 0 } }]);
  assert.deepEqual(findNode(result.tree, "dev").children.map((child) => child.id), ["mdn", "github"]);
}

{
  const fake = createFakeApi(nativeTree());
  await assert.rejects(
    () => reorderBookmarkWithinParent(fake.api, { sourceBookmarkId: "outside", targetBookmarkId: "github" }),
    /same native parent/i,
    "cross-parent drag sorting is rejected instead of treated as global sorting"
  );
  assert.deepEqual(clone(fake.calls.move), []);
}


{
  const fake = createFakeApi(nativeTree());
  const preview = [
    { bookmarkId: "outside", categoryId: "dev" },
    { bookmarkId: "github", categoryId: "all" }
  ];
  assert.deepEqual(clone(fake.calls.move), [], "preview data alone does not mutate native bookmarks");
  const result = await applyClassificationPreview(fake.api, { items: preview });
  assert.equal(result.status, "applied");
  assert.deepEqual(clone(fake.calls.create), [{ parentId: "bar", title: "\u672a\u5206\u7c7b" }]);
  assert.deepEqual(clone(fake.calls.move), [
    { id: "outside", destination: { parentId: "dev" } },
    { id: "github", destination: { parentId: "created-1" } }
  ]);
}

{
  const fake = createFakeApi(nativeTree(), { failMoveIds: ["outside"] });
  const result = await applyClassificationPreview(fake.api, { items: [{ bookmarkId: "outside", categoryId: "dev" }] });
  assert.equal(result.status, "partial");
  assert.deepEqual(clone(result.failed.map((item) => item.id)), ["outside"]);
}

{
  const fake = createFakeApi(nativeTree());
  const preview = [
    { previewId: "import-1", title: "Docs", url: "https://docs.example/", categoryId: "study" },
    { previewId: "import-2", title: "GitHub duplicate", url: "https://github.com/#readme", categoryId: "dev" },
    { previewId: "import-3", title: "Inbox", url: "https://inbox.example/", categoryId: "all" }
  ];
  assert.deepEqual(clone(fake.calls.create), [], "import preview data alone does not create native bookmarks");
  const result = await applyImportPreview(fake.api, { items: preview });
  assert.equal(result.status, "applied");
  assert.deepEqual(clone(result.createdIds), ["created-1", "created-3"]);
  assert.deepEqual(clone(result.duplicateIds), ["github"]);
  assert.deepEqual(clone(fake.calls.create), [
    { parentId: "study", title: "Docs", url: "https://docs.example/" },
    { parentId: "bar", title: "\u672a\u5206\u7c7b" },
    { parentId: "created-2", title: "Inbox", url: "https://inbox.example/" }
  ]);
}

{
  const fake = createFakeApi(nativeTree());
  const result = await applyImportPreview(fake.api, {
    items: [{ previewId: "import-fail", title: "Broken", url: "https://broken.example/", categoryId: "missing-folder" }]
  });
  assert.equal(result.status, "partial");
  assert.deepEqual(clone(result.createdIds), []);
  assert.deepEqual(clone(result.failed.map((item) => item.previewId)), ["import-fail"]);
}
console.log("legacy native commands cover bookmark save, move, sibling order, classification apply, and import apply operations");
