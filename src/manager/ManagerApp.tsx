import {
  closestCenter,
  DndContext,
  DragEndEvent,
  KeyboardSensor,
  PointerSensor,
  useSensor,
  useSensors
} from "@dnd-kit/core";
import {
  SortableContext,
  sortableKeyboardCoordinates,
  useSortable,
  verticalListSortingStrategy
} from "@dnd-kit/sortable";
import { CSS } from "@dnd-kit/utilities";
import {
  Archive,
  Brain,
  CheckCircle2,
  ChevronDown,
  ChevronRight,
  Download,
  ExternalLink,
  FilePlus2,
  Folder,
  FolderPlus,
  GripVertical,
  MoreHorizontal,
  Search,
  Settings,
  ShieldCheck,
  Sparkles,
  Trash2,
  Undo2,
  Upload
} from "lucide-react";
import { useMemo, useState } from "react";
import { classifyWithLocalRules } from "../ai/classifier";
import { countBookmarks, countFolders, flattenBookmarks, searchBookmarks } from "../bookmarks/bookmarkTree";
import { defaultCategories, defaultSettings } from "../shared/defaults";
import { mockBookmarks, mockPreviewItems, mockUndoAction } from "../shared/mockData";
import type { BookmarkNode, Category, ImportPreviewItem, UndoAction } from "../shared/types";

type PrototypeVariant = "workbench" | "import" | "audit";

const variantLabels: Record<PrototypeVariant, string> = {
  workbench: "Workbench",
  import: "Import review",
  audit: "AI + categories"
};

export function ManagerApp() {
  const [bookmarks, setBookmarks] = useState<BookmarkNode[]>(mockBookmarks);
  const [categories, setCategories] = useState<Category[]>(defaultCategories);
  const [previewItems, setPreviewItems] = useState<ImportPreviewItem[]>(mockPreviewItems);
  const [selectedId, setSelectedId] = useState("folder-tabfolio");
  const [expanded, setExpanded] = useState<Set<string>>(
    () => new Set(["root-bookmarks-bar", "root-other", "folder-dev", "folder-tools", "folder-tabfolio"])
  );
  const [query, setQuery] = useState("");
  const [undoAction, setUndoAction] = useState<UndoAction | undefined>(mockUndoAction);
  const [variant, setVariant] = useState<PrototypeVariant>(() => {
    const param = new URLSearchParams(location.search).get("variant");
    return isVariant(param) ? param : "workbench";
  });

  const sensors = useSensors(
    useSensor(PointerSensor, { activationConstraint: { distance: 6 } }),
    useSensor(KeyboardSensor, { coordinateGetter: sortableKeyboardCoordinates })
  );

  const flat = useMemo(() => flattenBookmarks(bookmarks), [bookmarks]);
  const searchResults = useMemo(() => searchBookmarks(bookmarks, query).slice(0, 12), [bookmarks, query]);
  const selected = useMemo(() => findNode(bookmarks, selectedId), [bookmarks, selectedId]);
  const totalBookmarks = countBookmarks(bookmarks);
  const totalFolders = countFolders(bookmarks);
  const duplicateCount = previewItems.filter((item) => item.duplicate).length;

  function changeVariant(nextVariant: PrototypeVariant) {
    const params = new URLSearchParams(location.search);
    params.set("variant", nextVariant);
    history.replaceState(null, "", `${location.pathname}?${params.toString()}`);
    setVariant(nextVariant);
  }

  function toggleExpanded(id: string) {
    setExpanded((current) => {
      const next = new Set(current);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  }

  function handleDragEnd(event: DragEndEvent) {
    const activeId = String(event.active.id);
    const overId = event.over?.id ? String(event.over.id) : undefined;
    if (!overId || activeId === overId) return;

    setBookmarks((current) => {
      const activeParent = findParent(current, activeId);
      const activeIndex = activeParent?.children?.findIndex((child) => child.id === activeId);
      const result = moveNode(current, activeId, overId);
      if (result.changed) {
        setUndoAction({
          type: "move",
          label: `已移动 ${result.moved?.title ?? "书签"}`,
          nodeId: activeId,
          previousParentId: activeParent?.id ?? "",
          previousIndex: activeIndex === -1 ? undefined : activeIndex
        });
      }
      return result.tree;
    });
  }

  function runLocalAnalysis() {
    const imported = previewItems.map(({ id, title, url, originalPath }) => ({
      id,
      title,
      url,
      originalPath
    }));
    setPreviewItems(classifyWithLocalRules(imported, categories, bookmarks));
  }

  function addCategory() {
    const nextIndex = categories.length + 1;
    setCategories((current) => [
      ...current,
      {
        id: `custom-${Date.now()}`,
        name: `自定义分类 ${nextIndex}`,
        description: "用户自定义分类。",
        keywords: [],
        color: "#2F80ED"
      }
    ]);
  }

  function removeCategory(id: string) {
    setCategories((current) => current.filter((category) => category.id !== id));
  }

  return (
    <div className="manager-shell">
      <aside className="rail" aria-label="TabFolio navigation">
        <div className="brand-lockup">
          <div className="brand-mark" aria-hidden="true">
            TF
          </div>
          <div>
            <h1>TabFolio</h1>
            <p>原生书签工作台</p>
          </div>
        </div>

        <nav className="rail-nav" aria-label="Manager sections">
          <button className="rail-link is-active" type="button">
            <Archive size={18} />
            书签树
          </button>
          <button className="rail-link" type="button">
            <Upload size={18} />
            导入
          </button>
          <button className="rail-link" type="button">
            <Brain size={18} />
            AI 分类
          </button>
          <button className="rail-link" type="button">
            <Settings size={18} />
            设置
          </button>
        </nav>

        <div className="rail-stats" aria-label="Bookmark summary">
          <Stat label="书签" value={totalBookmarks.toString()} />
          <Stat label="文件夹" value={totalFolders.toString()} />
          <Stat label="重复待处理" value={duplicateCount.toString()} tone="warning" />
        </div>
      </aside>

      <main className="workspace" aria-label="TabFolio manager workspace">
        <header className="workspace-header">
          <div>
            <p className="eyebrow">MVP prototype</p>
            <h2>{variantLabels[variant]}</h2>
          </div>
          <div className="header-actions">
            <button className="button ghost" type="button">
              <Download size={16} />
              备份
            </button>
            <button className="button secondary" type="button" onClick={runLocalAnalysis}>
              <Sparkles size={16} />
              本地分析
            </button>
            <button className="button primary" type="button">
              <Upload size={16} />
              导入书签
            </button>
          </div>
        </header>

        <div className="search-row">
          <Search size={18} aria-hidden="true" />
          <input
            value={query}
            onChange={(event) => setQuery(event.target.value)}
            placeholder="搜索书签、文件夹或 URL"
            aria-label="搜索书签、文件夹或 URL"
          />
        </div>

        {query ? (
          <section className="search-results" aria-label="Search results">
            {searchResults.map((result) => (
              <button
                className="result-row"
                key={result.id}
                type="button"
                onClick={() => setSelectedId(result.id)}
              >
                {result.isFolder ? <Folder size={16} /> : <ExternalLink size={16} />}
                <span>{result.title}</span>
                <small>{result.path.join(" / ")}</small>
              </button>
            ))}
          </section>
        ) : null}

        {variant === "workbench" ? (
          <DndContext sensors={sensors} collisionDetection={closestCenter} onDragEnd={handleDragEnd}>
            <section className="tree-surface" aria-label="Native bookmark tree">
              <TreeList
                nodes={bookmarks}
                selectedId={selectedId}
                expanded={expanded}
                onSelect={setSelectedId}
                onToggle={toggleExpanded}
              />
            </section>
          </DndContext>
        ) : null}

        {variant === "import" ? (
          <ImportReview items={previewItems} categories={categories} onItemsChange={setPreviewItems} />
        ) : null}

        {variant === "audit" ? (
          <CategoryAndAISettings
            categories={categories}
            onAddCategory={addCategory}
            onRemoveCategory={removeCategory}
          />
        ) : null}
      </main>

      <aside className="inspector" aria-label="Selection inspector">
        <section className="panel selected-panel">
          <div className="panel-heading">
            <span>当前选择</span>
            <button className="icon-button" type="button" aria-label="更多操作" title="更多操作">
              <MoreHorizontal size={18} />
            </button>
          </div>
          <h3>{selected?.title ?? "未选择"}</h3>
          {selected?.url ? <p className="url-line">{selected.url}</p> : <p className="muted">文件夹</p>}
          <div className="button-grid">
            <button className="button ghost" type="button">
              <FilePlus2 size={16} />
              新书签
            </button>
            <button className="button ghost" type="button">
              <FolderPlus size={16} />
              新文件夹
            </button>
          </div>
        </section>

        <section className="panel health-panel">
          <div className="status-line success">
            <ShieldCheck size={18} />
            <span>原生书签为主数据源</span>
          </div>
          <div className="status-line warning">
            <Brain size={18} />
            <span>{defaultSettings.ai.enabled ? "AI 已配置" : "未配置 AI，使用本地规则"}</span>
          </div>
          <div className="status-line">
            <CheckCircle2 size={18} />
            <span>写入前预览确认</span>
          </div>
        </section>

        {undoAction ? (
          <section className="undo-toast" aria-live="polite">
            <span>{undoAction.label}</span>
            <button className="button mini" type="button" onClick={() => setUndoAction(undefined)}>
              <Undo2 size={14} />
              撤销
            </button>
          </section>
        ) : null}
      </aside>

      <div className="prototype-switcher" aria-label="Prototype variants">
        <span>PROTOTYPE</span>
        {(Object.keys(variantLabels) as PrototypeVariant[]).map((key) => (
          <button
            key={key}
            className={key === variant ? "is-active" : ""}
            type="button"
            onClick={() => changeVariant(key)}
          >
            {variantLabels[key]}
          </button>
        ))}
      </div>
    </div>
  );
}

function Stat({ label, value, tone }: { label: string; value: string; tone?: "warning" }) {
  return (
    <div className={`stat ${tone ?? ""}`}>
      <strong>{value}</strong>
      <span>{label}</span>
    </div>
  );
}

function TreeList({
  nodes,
  selectedId,
  expanded,
  onSelect,
  onToggle,
  level = 0
}: {
  nodes: BookmarkNode[];
  selectedId: string;
  expanded: Set<string>;
  onSelect: (id: string) => void;
  onToggle: (id: string) => void;
  level?: number;
}) {
  return (
    <SortableContext items={nodes.map((node) => node.id)} strategy={verticalListSortingStrategy}>
      <div className="tree-list" role={level === 0 ? "tree" : "group"}>
        {nodes.map((node) => (
          <TreeRow
            key={node.id}
            node={node}
            selectedId={selectedId}
            expanded={expanded}
            onSelect={onSelect}
            onToggle={onToggle}
            level={level}
          />
        ))}
      </div>
    </SortableContext>
  );
}

function TreeRow({
  node,
  selectedId,
  expanded,
  onSelect,
  onToggle,
  level
}: {
  node: BookmarkNode;
  selectedId: string;
  expanded: Set<string>;
  onSelect: (id: string) => void;
  onToggle: (id: string) => void;
  level: number;
}) {
  const isFolder = !node.url;
  const isExpanded = expanded.has(node.id);
  const { attributes, listeners, setNodeRef, transform, transition, isDragging } = useSortable({
    id: node.id
  });

  const style = {
    transform: CSS.Transform.toString(transform),
    transition
  };

  return (
    <div ref={setNodeRef} style={style} className={isDragging ? "tree-item is-dragging" : "tree-item"}>
      <div
        className={selectedId === node.id ? "tree-row is-selected" : "tree-row"}
        style={{ paddingLeft: `${12 + level * 18}px` }}
        role="treeitem"
        aria-expanded={isFolder ? isExpanded : undefined}
        aria-selected={selectedId === node.id}
      >
        <button className="drag-handle" type="button" aria-label={`拖拽 ${node.title}`} {...attributes} {...listeners}>
          <GripVertical size={15} />
        </button>
        {isFolder ? (
          <button className="expander" type="button" onClick={() => onToggle(node.id)} aria-label="展开或折叠文件夹">
            {isExpanded ? <ChevronDown size={15} /> : <ChevronRight size={15} />}
          </button>
        ) : (
          <span className="expander-placeholder" />
        )}
        {isFolder ? <Folder size={17} className="folder-icon" /> : <ExternalLink size={16} className="link-icon" />}
        <button className="tree-label" type="button" onClick={() => onSelect(node.id)}>
          <span>{node.title}</span>
          {node.url ? <small>{node.url.replace(/^https?:\/\//, "")}</small> : null}
        </button>
        <button className="icon-button row-action" type="button" aria-label={`删除 ${node.title}`} title="删除">
          <Trash2 size={16} />
        </button>
      </div>
      {isFolder && isExpanded && node.children?.length ? (
        <TreeList
          nodes={node.children}
          selectedId={selectedId}
          expanded={expanded}
          onSelect={onSelect}
          onToggle={onToggle}
          level={level + 1}
        />
      ) : null}
    </div>
  );
}

function ImportReview({
  items,
  categories,
  onItemsChange
}: {
  items: ImportPreviewItem[];
  categories: Category[];
  onItemsChange: (items: ImportPreviewItem[]) => void;
}) {
  function updateCategory(itemId: string, categoryId: string) {
    const category = categories.find((candidate) => candidate.id === categoryId);
    if (!category) return;
    onItemsChange(
      items.map((item) =>
        item.id === itemId
          ? { ...item, categoryId, categoryName: category.name, source: "manual", skipped: false }
          : item
      )
    );
  }

  function toggleSkipped(itemId: string) {
    onItemsChange(items.map((item) => (item.id === itemId ? { ...item, skipped: !item.skipped } : item)));
  }

  return (
    <section className="import-surface" aria-label="Import preview">
      <div className="drop-zone">
        <Upload size={24} />
        <div>
          <h3>导入 bookmarks.html</h3>
          <p>首版原型展示分类预览。真实文件解析将在导入流程接入。</p>
        </div>
        <button className="button primary" type="button">
          选择文件
        </button>
      </div>

      <div className="preview-table">
        <div className="preview-head">
          <span>书签</span>
          <span>建议分类</span>
          <span>状态</span>
          <span>写入</span>
        </div>
        {items.map((item) => (
          <div className={item.skipped ? "preview-row is-skipped" : "preview-row"} key={item.id}>
            <div>
              <strong>{item.title}</strong>
              <small>{item.url}</small>
            </div>
            <select
              value={item.categoryId}
              onChange={(event) => updateCategory(item.id, event.target.value)}
              aria-label={`调整 ${item.title} 的分类`}
            >
              {categories.map((category) => (
                <option value={category.id} key={category.id}>
                  {category.name}
                </option>
              ))}
            </select>
            <span className={item.duplicate ? "pill warning" : "pill"}>
              {item.duplicate ? "重复" : item.source === "ai" ? "AI" : item.source === "manual" ? "手动" : "本地规则"}
            </span>
            <label className="switch-row">
              <input checked={!item.skipped} onChange={() => toggleSkipped(item.id)} type="checkbox" />
              写入
            </label>
          </div>
        ))}
      </div>
    </section>
  );
}

function CategoryAndAISettings({
  categories,
  onAddCategory,
  onRemoveCategory
}: {
  categories: Category[];
  onAddCategory: () => void;
  onRemoveCategory: (id: string) => void;
}) {
  return (
    <section className="settings-grid" aria-label="AI and categories">
      <div className="settings-card">
        <div className="panel-heading">
          <span>AI 设置</span>
          <Brain size={18} />
        </div>
        <label>
          Base URL
          <input placeholder="https://api.example.com/v1" />
        </label>
        <label>
          API Key
          <input placeholder="sk-..." type="password" />
        </label>
        <label>
          Model
          <input defaultValue="mimo" />
        </label>
        <div className="button-grid">
          <button className="button secondary" type="button">
            测试连接
          </button>
          <button className="button ghost" type="button">
            清空配置
          </button>
        </div>
      </div>

      <div className="settings-card category-editor">
        <div className="panel-heading">
          <span>分类体系</span>
          <button className="button mini" type="button" onClick={onAddCategory}>
            新增
          </button>
        </div>
        {categories.map((category) => (
          <div className="category-row" key={category.id}>
            <span style={{ backgroundColor: category.color }} aria-hidden="true" />
            <div>
              <strong>{category.name}</strong>
              <small>{category.description}</small>
            </div>
            <button
              className="icon-button"
              type="button"
              aria-label={`删除 ${category.name}`}
              title="删除空分类"
              onClick={() => onRemoveCategory(category.id)}
            >
              <Trash2 size={16} />
            </button>
          </div>
        ))}
      </div>
    </section>
  );
}

function isVariant(value: string | null): value is PrototypeVariant {
  return value === "workbench" || value === "import" || value === "audit";
}

function findNode(nodes: BookmarkNode[], id: string): BookmarkNode | undefined {
  for (const node of nodes) {
    if (node.id === id) return node;
    const child = findNode(node.children ?? [], id);
    if (child) return child;
  }
  return undefined;
}

function findParent(nodes: BookmarkNode[], id: string): BookmarkNode | undefined {
  for (const node of nodes) {
    if (node.children?.some((child) => child.id === id)) return node;
    const parent = findParent(node.children ?? [], id);
    if (parent) return parent;
  }
  return undefined;
}

function moveNode(
  tree: BookmarkNode[],
  activeId: string,
  overId: string
): { tree: BookmarkNode[]; changed: boolean; moved?: BookmarkNode } {
  const { nextTree, removed } = removeNode(tree, activeId);
  if (!removed) return { tree, changed: false };

  const over = findNode(nextTree, overId);
  if (!over) return { tree, changed: false };

  if (!over.url) {
    return {
      tree: insertIntoFolder(nextTree, over.id, { ...removed, parentId: over.id }),
      changed: true,
      moved: removed
    };
  }

  const parent = findParent(nextTree, overId);
  if (!parent) return { tree, changed: false };
  const index = parent.children?.findIndex((child) => child.id === overId) ?? 0;
  return {
    tree: insertIntoFolder(nextTree, parent.id, { ...removed, parentId: parent.id }, index),
    changed: true,
    moved: removed
  };
}

function removeNode(nodes: BookmarkNode[], id: string): { nextTree: BookmarkNode[]; removed?: BookmarkNode } {
  let removed: BookmarkNode | undefined;
  const nextTree = nodes
    .map((node) => {
      if (node.id === id) {
        removed = node;
        return undefined;
      }
      if (!node.children?.length) return node;
      const result = removeNode(node.children, id);
      if (result.removed) removed = result.removed;
      return { ...node, children: result.nextTree };
    })
    .filter(Boolean) as BookmarkNode[];

  return { nextTree, removed };
}

function insertIntoFolder(
  nodes: BookmarkNode[],
  folderId: string,
  nodeToInsert: BookmarkNode,
  index?: number
): BookmarkNode[] {
  return nodes.map((node) => {
    if (node.id === folderId) {
      const children = [...(node.children ?? [])];
      const insertIndex = index == null ? children.length : Math.max(0, Math.min(index, children.length));
      children.splice(insertIndex, 0, nodeToInsert);
      return { ...node, children };
    }
    if (!node.children?.length) return node;
    return { ...node, children: insertIntoFolder(node.children, folderId, nodeToInsert, index) };
  });
}
