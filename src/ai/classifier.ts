import type { AIConfig, Category, ImportedBookmark, ImportPreviewItem } from "../shared/types";
import { collectUrls, normalizeUrl } from "../bookmarks/bookmarkTree";
import type { BookmarkNode } from "../shared/types";

type AIClassification = {
  id: string;
  categoryId: string;
};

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
  if (!config.enabled || !config.baseUrl || !config.apiKey) {
    return classifyWithLocalRules(bookmarks, categories, existingTree);
  }

  const endpoint = new URL("chat/completions", ensureTrailingSlash(config.baseUrl));
  const response = await fetch(endpoint, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Authorization: `Bearer ${config.apiKey}`
    },
    body: JSON.stringify({
      model: config.model || "mimo",
      temperature: 0,
      response_format: { type: "json_object" },
      messages: [
        {
          role: "system",
          content:
            "You classify browser bookmarks. Return JSON only: {\"items\":[{\"id\":\"...\",\"categoryId\":\"...\"}]}. Choose only from the provided categories."
        },
        {
          role: "user",
          content: JSON.stringify({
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

  const payload = (await response.json()) as {
    choices?: Array<{ message?: { content?: string } }>;
  };
  const content = payload.choices?.[0]?.message?.content;
  if (!content) throw new Error("AI response did not include content");

  const parsed = JSON.parse(content) as { items?: AIClassification[] };
  const byId = new Map((parsed.items ?? []).map((item) => [item.id, item.categoryId]));
  const local = classifyWithLocalRules(bookmarks, categories, existingTree);

  return local.map((item) => {
    const category = categories.find((candidate) => candidate.id === byId.get(item.id));
    if (!category) return item;
    return {
      ...item,
      categoryId: category.id,
      categoryName: category.name,
      source: "ai"
    };
  });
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
