import { useLayoutEffect, useRef, useState } from "react";
import type { ProductLocale } from "../i18n/catalog";
import { useProductLocale } from "../i18n/product-locale";
import { brandIcon } from "../shared/brand";
import "./community.css";

// Exact matches in desktop/go/host/native/actions.h. No links from the notice feed.
const discord = "https://discord.gg/zXvZ8qUN7u";
const github = "https://github.com/tyRant-yun/AskSolver";

const copy = {
  "zh-CN": {
    title: "欢迎使用 AskSolver",
    intro: "选一手牌，比较不同动作的 EV，再让 AI 帮你读懂结果。",
    join: "加入 Discord 社区",
    star: "在 GitHub 上给 AskSolver 点 Star",
    note: "想一起复盘或提建议？来 Discord 聊聊。如果 AskSolver 对你有帮助，欢迎在 GitHub 上点个 Star。",
    start: "进入工作台",
  },
  en: {
    title: "Welcome to AskSolver",
    intro:
      "Start with one hand. Compare the EVs of different actions, then ask the AI why they differ.",
    join: "Join the Discord community",
    star: "Star AskSolver on GitHub",
    note: "Join us on Discord for off-table hand reviews, questions and feedback. If AskSolver helps you, a star on GitHub would mean a lot.",
    start: "Open workspace",
  },
};

export function CommunityLinks({ locale }: { locale: ProductLocale }) {
  const { join, star } = copy[locale];
  return (
    <div className="community-links">
      <a
        href={discord}
        target="_blank"
        rel="noopener noreferrer"
        aria-label={join}
        title={join}
      >
        <svg aria-hidden="true" viewBox="0 0 24 24">
          <path d="M21 11a9 8 0 0 1-9 8 10 10 0 0 1-4-.8L3 20l1.5-4.6A8 8 0 0 1 3 11a9 8 0 0 1 18 0Z" />
          <path d="M8 11h.1m3.9 0h.1m3.9 0h.1" strokeWidth="2.8" />
        </svg>
        <span>Discord</span>
      </a>
      <a
        href={github}
        target="_blank"
        rel="noopener noreferrer"
        aria-label={star}
        title={star}
      >
        <svg aria-hidden="true" viewBox="0 0 24 24">
          <path d="m12 2 3 6.4 7 1-5 4.9 1.2 7L12 18l-6.2 3.3 1.2-7-5-4.9 7-1Z" />
        </svg>
        <span>GitHub Star</span>
      </a>
    </div>
  );
}

export function FirstLaunchWelcome() {
  const { locale } = useProductLocale();
  const [language, setLanguage] = useState<ProductLocale>();
  const dialog = useRef<HTMLDialogElement>(null);
  const enter = useRef<HTMLButtonElement>(null);

  useLayoutEffect(() => {
    // The one-shot host claim may finish before or after React mounts.
    function consume() {
      const root = document.documentElement;
      if (root.dataset.firstLaunch !== "true") return;
      delete root.dataset.firstLaunch;
      setLanguage(locale);
    }
    consume();
    window.addEventListener("asksolver:first-launch", consume);
    return () => window.removeEventListener("asksolver:first-launch", consume);
  }, [locale]);

  useLayoutEffect(() => {
    if (language && dialog.current && !dialog.current.open) {
      dialog.current.showModal();
      enter.current?.focus();
    }
  }, [language]);

  if (!language) return null;
  const text = copy[language];
  const english = language === "en";
  return (
    <dialog
      ref={dialog}
      className="community-welcome"
      lang={language}
      aria-labelledby="welcome-title"
      aria-describedby="welcome-intro welcome-note"
      onClose={() => setLanguage(undefined)}
    >
      <div className="welcome-top">
        <img src={brandIcon} width="44" height="44" alt="" />
        <button
          type="button"
          lang={english ? "zh-CN" : "en"}
          onClick={() => setLanguage(english ? "zh-CN" : "en")}
        >
          {english ? "中文" : "English"}
        </button>
      </div>
      <h2 id="welcome-title">{text.title}</h2>
      <p id="welcome-intro">{text.intro}</p>
      <p id="welcome-note">{text.note}</p>
      <CommunityLinks locale={language} />
      <form method="dialog">
        <button ref={enter} type="submit">
          {text.start}
        </button>
      </form>
    </dialog>
  );
}
