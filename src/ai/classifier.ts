import type { AIConfig, Category, ImportedBookmark, ImportPreviewItem } from "../shared/types";
import { collectUrls, normalizeUrl } from "../bookmarks/bookmarkTree";
import type { BookmarkNode } from "../shared/types";

const aiRequestTimeoutMs = 90000;

type AIClassification = {
  id: string;
  categoryId: string;
  confidence?: number;
  reason?: string;
};

export const bookmarkClassificationSystemPrompt = [
  "你是 TabFolio 的浏览器书签分类助手。",
  "任务：根据书签标题、URL、原始文件夹路径，把每个书签归入最合适的分类。",
  "硬性规则：",
  "1. 只能使用用户提供的 categories[].id，禁止发明新分类。",
  "2. 每个输入 bookmark 都必须返回一条结果，不要遗漏，也不要新增。",
  "3. 如果多个分类都合适，优先选择更具体、更能体现长期用途的分类。",
  "4. 如果信息不足或无法判断，选择待整理/未知/收件箱类分类；如果没有这类分类，选择最接近的分类。",
  "5. 不要访问网页，不要根据标题之外的内容臆测。",
  "6. 返回 JSON 对象，不要 Markdown，不要解释性正文。",
  '输出格式：{"items":[{"id":"bookmark id","categoryId":"category id","confidence":0.0,"reason":"20字内中文理由"}]}',
  "confidence 范围 0 到 1；reason 只解释分类依据。"
].join("\n");

export function classifyWithLocalRules(
  bookmarks: ImportedBookmark[],
  categories: Category[],
  existingTree: BookmarkNode[]
): ImportPreviewItem[] {
  const existingUrls = collectUrls(existingTree);
  return bookmarks.map((bookmark) => {
    const normalizedUrl = normalizeUrl(bookmark.url);
    const category = pickLocalCategory(bookmark, categories);
    const duplicate = existingUrls.has(normalizedUrl);
    return {
      ...bookmark,
      categoryId: category.id,
      categoryName: category.name,
      source: "local-rule",
      duplicate,
      skipped: duplicate,
      reason: duplicate ? "URL 已存在于当前浏览器书签" : undefined
    };
  });
}

export async function classifyWithAI(
  bookmarks: ImportedBookmark[],
  categories: Category[],
  existingTree: BookmarkNode[],
  config: AIConfig
): Promise<ImportPreviewItem[]> {
  if (!config.enabled || !config.baseUrl || !config.apiKey || !config.model.trim()) {
    return classifyWithLocalRules(bookmarks, categories, existingTree);
  }

  const endpoint = new URL("chat/completions", ensureTrailingSlash(config.baseUrl));
  const controller = new AbortController();
  const timeoutId = setTimeout(() => {
    controller.abort(new Error(`AI request exceeded ${Math.round(aiRequestTimeoutMs / 1000)} seconds`));
  }, aiRequestTimeoutMs);
  let payload: { choices?: Array<{ message?: { content?: string } }> };

  try {
    const response = await fetch(endpoint, {
      method: "POST",
      signal: controller.signal,
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${config.apiKey}`
      },
      body: JSON.stringify({
        model: config.model.trim(),
        temperature: 0,
        response_format: { type: "json_object" },
        messages: [
          {
            role: "system",
            content: bookmarkClassificationSystemPrompt
          },
          {
            role: "user",
            content: JSON.stringify({
              task: "classify-browser-bookmarks",
              outputLanguage: "zh-CN",
              categories: categories.map(({ id, name, description, keywords }) => ({
                id,
                name,
                description,
                keywords
              })),
              bookmarks: bookmarks.map(({ id, title, url, originalPath }) => ({
                id,
                title,
                url,
                originalPath
              }))
            })
          }
        ]
      })
    });

    if (!response.ok) {
      throw new Error(`AI request failed with ${response.status}`);
    }

    payload = (await response.json()) as {
      choices?: Array<{ message?: { content?: string } }>;
    };
  } catch (error) {
    if (controller.signal.aborted) {
      throw new Error(`AI request exceeded ${Math.round(aiRequestTimeoutMs / 1000)} seconds`);
    }
    throw error;
  } finally {
    clearTimeout(timeoutId);
  }
  const content = payload.choices?.[0]?.message?.content;
  if (!content) throw new Error("AI response did not include content");

  const parsed = parseAIClassificationContent(content);
  const byId = new Map((parsed.items ?? []).map((item) => [item.id, item]));
  const local = classifyWithLocalRules(bookmarks, categories, existingTree);

  return local.map((item) => {
    const classification = byId.get(item.id);
    const category = categories.find((candidate) => candidate.id === classification?.categoryId);
    if (!category) return item;
    return {
      ...item,
      categoryId: category.id,
      categoryName: category.name,
      source: "ai",
      reason: item.duplicate ? item.reason : classification?.reason
    };
  });
}

function parseAIClassificationContent(content: string): { items?: AIClassification[] } {
  try {
    return JSON.parse(content) as { items?: AIClassification[] };
  } catch {
    const jsonMatch = content.match(/```(?:json)?\s*([\s\S]*?)```/) ?? content.match(/\{[\s\S]*\}/);
    if (!jsonMatch) throw new Error("AI response was not valid JSON");
    const json = jsonMatch[1] ?? jsonMatch[0];
    return JSON.parse(json) as { items?: AIClassification[] };
  }
}

function pickLocalCategory(bookmark: ImportedBookmark, categories: Category[]): Category {
  const haystack = `${bookmark.title} ${bookmark.url} ${bookmark.originalPath.join(" ")}`.toLowerCase();
  return (
    categories.find((category) =>
      category.keywords.some((keyword) => haystack.includes(keyword.toLowerCase()))
    ) ?? categories.find((category) => category.id === "inbox") ?? categories[0]
  );
}

function ensureTrailingSlash(value: string): string {
  return value.endsWith("/") ? value : `${value}/`;
}
