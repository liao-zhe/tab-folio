import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import vm from "node:vm";
import ts from "typescript";

function loadTsModule(path, requireMap = {}) {
  const source = readFileSync(new URL(path, import.meta.url), "utf8");
  const transpiled = ts.transpileModule(source, {
    compilerOptions: {
      module: ts.ModuleKind.CommonJS,
      target: ts.ScriptTarget.ES2020
    }
  }).outputText;

  const module = { exports: {} };
  const context = vm.createContext({
    exports: module.exports,
    module,
    require(specifier) {
      if (specifier in requireMap) return requireMap[specifier];
      throw new Error(`Unexpected require: ${specifier}`);
    }
  });
  vm.runInContext(transpiled, context);
  return module.exports;
}

const nativeCategoryModel = loadTsModule("../src/bookmarks/nativeCategoryModel.ts");
const {
  createCategoryFolder,
  renameCategoryFolder
} = loadTsModule("../src/bookmarks/nativeBookmarkCommands.ts", {
  "./nativeCategoryModel": nativeCategoryModel
});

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

function createFakeApi(initialTree) {
  const tree = clone(initialTree);
  let nextId = 1;
  const calls = {
    create: [],
    update: [],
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
          children: []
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
            { id: "dev", parentId: "bar", title: "Dev", children: [] },
            { id: "study", parentId: "bar", title: "Study", children: [] }
          ]
        }
      ]
    }
  ];
}

{
  const fake = createFakeApi(nativeTree());
  const result = await createCategoryFolder(fake.api, " Design ");
  assert.equal(result.status, "created");
  assert.equal(result.folderId, "created-1");
  assert.deepEqual(clone(fake.calls.create), [{ parentId: "bar", title: "Design" }]);
  assert.equal(fake.calls.treeReads, 2, "create reads the tree before and after the native write");
  assert.ok(nativeCategoryModel.buildNativeCategoryModel(result.tree).categories.some((category) => category.label === "Design"));
}

{
  const fake = createFakeApi(nativeTree());
  const result = await createCategoryFolder(fake.api, "dev");
  assert.equal(result.status, "reused");
  assert.equal(result.folderId, "dev");
  assert.equal(fake.calls.create.length, 0, "duplicate category creation reuses the existing native folder");
}

{
  const fake = createFakeApi(nativeTree());
  const result = await renameCategoryFolder(fake.api, "study", "Learning");
  assert.equal(result.status, "renamed");
  assert.deepEqual(clone(fake.calls.update), [{ id: "study", changes: { title: "Learning" } }]);
  assert.ok(nativeCategoryModel.buildNativeCategoryModel(result.tree).categories.some((category) => category.label === "Learning"));
}

{
  const fake = createFakeApi(nativeTree());
  await assert.rejects(
    () => renameCategoryFolder(fake.api, "study", "Dev"),
    /already exists/i,
    "renaming to another Category Folder title is rejected"
  );
  assert.equal(fake.calls.update.length, 0);
}

{
  const fake = createFakeApi(nativeTree());
  await assert.rejects(
    () => renameCategoryFolder(fake.api, "all", "Everything"),
    /cannot be renamed/i,
    "All Bookmarks View is not a native Category Folder"
  );
}

console.log("native category commands create and rename bookmarks bar folders");
