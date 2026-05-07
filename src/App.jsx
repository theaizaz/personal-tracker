import { useState, useEffect, useCallback, useRef } from "react";
import { initDb, getSetting } from "./hooks/useDb.js";
import { useTimer } from "./hooks/useTimer.js";
import { getDayKey } from "./hooks/useDayKey.js";
import Sidebar from "./components/layout/Sidebar.jsx";
import TodayTab from "./components/today/TodayTab.jsx";
import GoalsTab from "./components/goals/GoalsTab.jsx";
import ProgressTab from "./components/progress/ProgressTab.jsx";
import ReportsTab from "./components/reports/ReportsTab.jsx";
import ChatTab from "./components/chat/ChatTab.jsx";
import SettingsPanel from "./components/settings/SettingsPanel.jsx";

function progressToTheme(pct) {
  if (pct >= 1.0) return "champion";
  if (pct >= 0.75) return "stride";
  if (pct >= 0.5) return "focused";
  if (pct >= 0.25) return "morning";
  return null;
}

export default function App() {
  const [tab, setTab] = useState("today");
  const [dayKey, setDayKey] = useState("");
  const [dayStartHour, setDayStartHour] = useState(6);
  const [provider, setProvider] = useState("gemini");
  const [claudeKey, setClaudeKey] = useState("");
  const [geminiKey, setGeminiKey] = useState("");
  const [ollamaModel, setOllamaModel] = useState("llama3.2");
  const [ready, setReady] = useState(false);
  const [showSettings, setShowSettings] = useState(false);
  const [toasts, setToasts] = useState([]);
  const [pendingGoalId, setPendingGoalId] = useState(null);
  const toastRef = useRef(0);
  const themeRef = useRef(null);

  const addToast = useCallback((message, type = "success") => {
    const id = ++toastRef.current;
    setToasts((prev) => [...prev, { id, message, type }]);
    const duration = type === "reward" ? 7000 : 4000;
    setTimeout(() => setToasts((prev) => prev.filter((t) => t.id !== id)), duration);
  }, []);

  const handleThemeChange = useCallback((pct) => {
    const t = progressToTheme(pct);
    if (t === themeRef.current) return;
    themeRef.current = t;
    if (t) {
      document.documentElement.setAttribute("data-theme", t);
    } else {
      document.documentElement.removeAttribute("data-theme");
    }
  }, []);

  useEffect(() => {
    themeRef.current = null;
    document.documentElement.removeAttribute("data-theme");
  }, [dayKey]);

  useEffect(() => {
    async function boot() {
      await initDb();
      const hour = Number(await getSetting("dayStartHour", "6"));
      setDayStartHour(hour);
      setDayKey(getDayKey(hour));
      setProvider(await getSetting("aiProvider", "gemini"));
      setClaudeKey(await getSetting("claudeApiKey", "") || "");
      setGeminiKey(await getSetting("geminiApiKey", "") || "");
      setOllamaModel(await getSetting("ollamaModel", "llama3.2") || "llama3.2");
      setReady(true);
    }
    boot().catch(console.error);
  }, []);

  const aiConfig = { provider, claudeKey, geminiKey, ollamaModel };
  const timer = useTimer(dayKey);

  if (!ready) {
    return (
      <div className="flex items-center justify-center h-screen bg-bg text-muted text-sm">
        <div className="flex flex-col items-center gap-3">
          <div className="w-8 h-8 border-2 border-accent border-t-transparent rounded-full animate-spin" />
          <span>Loading...</span>
        </div>
      </div>
    );
  }

  return (
    <div className="flex h-screen bg-bg overflow-hidden">
      <Sidebar tab={tab} setTab={setTab} onSettings={() => setShowSettings(true)} />

      <main className="flex-1 overflow-y-auto min-w-0">
        {tab === "today" && (
          <TodayTab
            dayKey={dayKey}
            addToast={addToast}
            timer={timer}
            dayStartHour={dayStartHour}
            aiConfig={aiConfig}
            onThemeChange={handleThemeChange}
          />
        )}
        {tab === "goals" && (
          <GoalsTab
            dayKey={dayKey}
            addToast={addToast}
            initialGoalId={pendingGoalId}
            onGoalIdConsumed={() => setPendingGoalId(null)}
          />
        )}
        {tab === "progress" && <ProgressTab />}
        {tab === "reports" && <ReportsTab aiConfig={aiConfig} addToast={addToast} />}
        {tab === "chat" && (
          <ChatTab
            aiConfig={aiConfig}
            dayKey={dayKey}
            dayStartHour={dayStartHour}
            addToast={addToast}
            onGoalCreated={(id) => { setPendingGoalId(id); setTab("goals"); }}
          />
        )}
      </main>

      {/* Toast stack */}
      <div className="fixed bottom-6 right-6 flex flex-col gap-2 z-50 pointer-events-none max-w-sm w-80">
        {toasts.map((t) => (
          <div
            key={t.id}
            className={`rounded-xl shadow-xl animate-${t.type === "reward" ? "reward-pop" : "slide-up"} border pointer-events-auto ${
              t.type === "error"
                ? "bg-surface border-danger/40 px-4 py-3"
                : t.type === "reward"
                ? "bg-surface border-accent/60 px-5 py-4"
                : "bg-surface border-accent/40 px-4 py-3"
            }`}
            style={t.type === "reward" ? {
              boxShadow: "0 0 24px rgb(var(--color-accent) / 0.2), 0 8px 32px rgba(0,0,0,0.4)",
            } : undefined}
          >
            {t.type === "reward" ? (
              <div className="flex flex-col gap-1">
                <div className="flex items-center gap-2 mb-0.5">
                  <span className="text-accent text-xs font-bold uppercase tracking-wider">Achievement</span>
                </div>
                <p className="text-text text-sm leading-snug">{t.message}</p>
              </div>
            ) : (
              <span className="text-text text-sm leading-snug">{t.message}</span>
            )}
          </div>
        ))}
      </div>

      {showSettings && (
        <SettingsPanel
          onClose={() => setShowSettings(false)}
          provider={provider}
          onProviderChange={setProvider}
          claudeKey={claudeKey}
          onClaudeKeyChange={setClaudeKey}
          geminiKey={geminiKey}
          onGeminiKeyChange={setGeminiKey}
          ollamaModel={ollamaModel}
          onOllamaModelChange={setOllamaModel}
          dayStartHour={dayStartHour}
          onDayStartHourChange={(h) => { setDayStartHour(h); setDayKey(getDayKey(h)); }}
        />
      )}
    </div>
  );
}
