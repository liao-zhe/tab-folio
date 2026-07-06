import React from "react";
import { createRoot } from "react-dom/client";
import { Archive, Brain, ExternalLink, FolderPlus, Settings, Upload } from "lucide-react";
import { openManagerPage } from "../extension/browserApi";
import "./popup.css";

function PopupApp() {
  async function handleOpenManager() {
    try {
      await openManagerPage();
      window.close();
    } catch {
      window.open("manager.html", "_blank", "noopener,noreferrer");
    }
  }

  return (
    <main className="popup-shell">
      <header className="popup-header">
        <div className="popup-mark" aria-hidden="true">
          TF
        </div>
        <div>
          <h1>TabFolio</h1>
          <p>标签页收纳册</p>
        </div>
      </header>

      <button className="primary-action" type="button" onClick={handleOpenManager}>
        <ExternalLink size={18} />
        打开管理页
      </button>

      <section className="quick-grid" aria-label="Quick actions">
        <button type="button">
          <Archive size={18} />
          当前书签
        </button>
        <button type="button">
          <Upload size={18} />
          导入
        </button>
        <button type="button">
          <Brain size={18} />
          AI 分类
        </button>
        <button type="button">
          <FolderPlus size={18} />
          新文件夹
        </button>
      </section>

      <section className="popup-status" aria-label="Status">
        <div>
          <strong>0</strong>
          <span>待确认</span>
        </div>
        <div>
          <strong>3</strong>
          <span>重复项</span>
        </div>
      </section>

      <button className="settings-link" type="button" onClick={handleOpenManager}>
        <Settings size={16} />
        设置 AI、分类和备份
      </button>
    </main>
  );
}

createRoot(document.getElementById("root") as HTMLElement).render(
  <React.StrictMode>
    <PopupApp />
  </React.StrictMode>
);
