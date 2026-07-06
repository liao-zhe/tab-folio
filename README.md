# tab-folio

TabFolio is a browser-native bookmark organizer that opens as a floating extension window on the current page.

## Docs

- [MVP 产品需求文档](docs/tabfolio-mvp-prd.zh-CN.md)
- [Design system](docs/design-system.md)

## Development

```powershell
npm install
npm run dev
npm run build
```

The primary extension experience is the injected floating window. During development, `manager.html` remains available as a secondary settings/prototype route at `http://127.0.0.1:5173/manager.html`.
