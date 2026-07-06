import type { AIConfig, AppSettings, Category } from "./types";

export const defaultCategories: Category[] = [
  {
    id: "dev-docs",
    name: "开发文档",
    description: "API、框架、语言、平台文档和开发参考。",
    keywords: ["docs", "developer", "mdn", "api", "github", "npm"],
    color: "#2F80ED"
  },
  {
    id: "ai-tools",
    name: "AI 工具",
    description: "AI 产品、模型、提示词、智能开发工具。",
    keywords: ["openai", "chatgpt", "claude", "gemini", "cursor", "ai"],
    color: "#7C3AED"
  },
  {
    id: "learning",
    name: "学习资料",
    description: "课程、教程、文章、博客和长期学习材料。",
    keywords: ["learn", "course", "tutorial", "blog", "教程", "学习"],
    color: "#436850"
  },
  {
    id: "design",
    name: "设计素材",
    description: "图标、字体、配色、图片、设计系统和灵感。",
    keywords: ["figma", "icon", "font", "color", "design", "素材"],
    color: "#D97706"
  },
  {
    id: "data",
    name: "数据工具",
    description: "数据查询、报表、分析、表格和接口平台。",
    keywords: ["data", "analytics", "table", "dataset", "聚合数据"],
    color: "#0F766E"
  },
  {
    id: "office",
    name: "办公协作",
    description: "文档、白板、流程图、团队协作和效率工具。",
    keywords: ["notion", "processon", "docs", "飞书", "语雀"],
    color: "#2563EB"
  },
  {
    id: "media",
    name: "媒体娱乐",
    description: "视频、音乐、直播和内容消费。",
    keywords: ["youtube", "bilibili", "music", "video", "直播"],
    color: "#C2410C"
  },
  {
    id: "shopping-life",
    name: "购物生活",
    description: "电商、地图、出行、生活服务和消费信息。",
    keywords: ["taobao", "jd", "amazon", "地图", "外卖"],
    color: "#B45309"
  },
  {
    id: "community",
    name: "社区资讯",
    description: "论坛、新闻、社交社区和订阅信息。",
    keywords: ["news", "community", "forum", "reddit", "资讯"],
    color: "#4F46E5"
  },
  {
    id: "inbox",
    name: "待整理",
    description: "暂时无法可靠判断分类的书签。",
    keywords: [],
    color: "#64748B"
  }
];

export const defaultAIConfig: AIConfig = {
  enabled: false,
  baseUrl: "",
  apiKey: "",
  model: "mimo"
};

export const defaultSettings: AppSettings = {
  locale: "system",
  ai: defaultAIConfig,
  categories: defaultCategories
};
