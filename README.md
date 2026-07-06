# TabFolio

TabFolio 标签页收纳册是一个浏览器原生书签整理插件。它不是独立网页应用，主体验是在当前网页上方弹出的悬浮整理窗口，用来搜索、分类、移动、打开、导入和 AI 整理浏览器书签。

## 当前方向

- 点击扩展按钮后，在当前页面注入悬浮整理台。
- 首屏结构参考桌面控制台：搜索栏、当前/全部窗口切换、分类卡片、当前分类列表、最近关闭侧栏。
- 数据源以浏览器原生书签为准，操作最终写回浏览器书签树。
- `manager.html` 只作为辅助设置、调试和原型页面，不是主入口。

## Docs

- [MVP 产品需求文档](docs/tabfolio-mvp-prd.zh-CN.md)
- [Design system](docs/design-system.md)

## Development

```powershell
npm install
npm run dev
npm run build
```

本地预览辅助页：`http://127.0.0.1:5173/tmp-floating-preview.html`。该文件只用于开发调试，不应提交。