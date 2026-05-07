import { useState, useEffect, useCallback } from "react";
import { setSetting, getLogs } from "../../hooks/useDb.js";

const PROVIDERS = [
  { id: "ollama", label: "Ollama (Local)", sub: "Free · Runs offline on your PC", badge: "OFFLINE" },
  { id: "gemini", label: "Gemini 2.0 Flash", sub: "Free · Google AI Studio", badge: "FREE" },
  { id: "claude", label: "Claude Haiku", sub: "Paid · Anthropic", badge: "" },
];

export default function SettingsPanel({
  onClose, provider, onProviderChange,
  claudeKey, onClaudeKeyChange,
  geminiKey, onGeminiKeyChange,
  ollamaModel, onOllamaModelChange,
  dayStartHour, onDayStartHourChange,
}) {
  const [localProvider, setLocalProvider] = useState(provider || "gemini");
  const [localClaudeKey, setLocalClaudeKey] = useState(claudeKey || "");
  const [localGeminiKey, setLocalGeminiKey] = useState(geminiKey || "");
  const [localOllamaModel, setLocalOllamaModel] = useState(ollamaModel || "llama3.2");
  const [localHour, setLocalHour] = useState(dayStartHour);
  const [showClaudeKey, setShowClaudeKey] = useState(false);
  const [showGeminiKey, setShowGeminiKey] = useState(false);
  const [saved, setSaved] = useState(false);
  const [showLogs, setShowLogs] = useState(false);
  const [logs, setLogs] = useState([]);
  const [ollamaModels, setOllamaModels] = useState([]);
  const [ollamaStatus, setOllamaStatus] = useState("idle"); // idle | loading | ok | error

  const fetchOllamaModels = useCallback(async () => {
    setOllamaStatus("loading");
    try {
      const res = await fetch("http://localhost:11434/api/tags");
      const data = await res.json();
      const names = (data.models || []).map((m) => m.name);
      setOllamaModels(names);
      setOllamaStatus(names.length > 0 ? "ok" : "error");
    } catch {
      setOllamaModels([]);
      setOllamaStatus("error");
    }
  }, []);

  useEffect(() => {
    if (localProvider === "ollama") fetchOllamaModels();
  }, [localProvider]);

  async function handleShowLogs() {
    const data = await getLogs(80);
    setLogs(data);
    setShowLogs(true);
  }

  async function handleSave() {
    await setSetting("aiProvider", localProvider);
    await setSetting("claudeApiKey", localClaudeKey);
    await setSetting("geminiApiKey", localGeminiKey);
    await setSetting("ollamaModel", localOllamaModel);
    await setSetting("dayStartHour", String(localHour));
    onProviderChange(localProvider);
    onClaudeKeyChange(localClaudeKey);
    onGeminiKeyChange(localGeminiKey);
    onOllamaModelChange(localOllamaModel);
    onDayStartHourChange(Number(localHour));
    setSaved(true);
    setTimeout(() => setSaved(false), 2000);
  }

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4">
      <div className="absolute inset-0 bg-black/60 backdrop-blur-sm" onClick={onClose} />
      <div className="relative w-full max-w-md bg-surface border border-border rounded-2xl shadow-2xl animate-slide-up">
        <div className="flex items-center justify-between px-6 py-4 border-b border-border">
          <h2 className="text-text font-semibold text-base">Settings</h2>
          <button onClick={onClose} className="w-8 h-8 flex items-center justify-center rounded-lg text-muted hover:text-text hover:bg-surface-2 transition-colors">
            <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
              <line x1="18" y1="6" x2="6" y2="18"/><line x1="6" y1="6" x2="18" y2="18"/>
            </svg>
          </button>
        </div>

        <div className="px-6 py-5 flex flex-col gap-5 max-h-[70vh] overflow-y-auto">
          {/* AI Provider */}
          <div>
            <label className="block text-text text-sm font-medium mb-2">AI Provider</label>
            <div className="flex flex-col gap-2">
              {PROVIDERS.map((p) => (
                <button
                  key={p.id}
                  onClick={() => setLocalProvider(p.id)}
                  className={`flex items-center gap-3 px-4 py-3 rounded-xl border text-left transition-all ${
                    localProvider === p.id
                      ? "border-accent/60 bg-accent/5"
                      : "border-border hover:border-border-2 bg-bg"
                  }`}
                >
                  <div className={`w-4 h-4 rounded-full border-2 flex items-center justify-center flex-shrink-0 ${
                    localProvider === p.id ? "border-accent" : "border-muted"
                  }`}>
                    {localProvider === p.id && <div className="w-2 h-2 rounded-full bg-accent" />}
                  </div>
                  <div className="flex-1 min-w-0">
                    <p className="text-text text-sm font-medium">{p.label}</p>
                    <p className="text-muted text-xs">{p.sub}</p>
                  </div>
                  {p.badge && (
                    <span className={`text-[10px] font-bold px-2 py-0.5 rounded-full ${
                      p.badge === "OFFLINE"
                        ? "bg-blue-500/15 text-blue-400"
                        : "bg-success/15 text-success"
                    }`}>
                      {p.badge}
                    </span>
                  )}
                </button>
              ))}
            </div>
          </div>

          {/* Ollama Model */}
          {localProvider === "ollama" && (
            <div>
              <div className="flex items-center justify-between mb-1">
                <label className="text-text text-sm font-medium">
                  Ollama Model
                  <span className="ml-2 text-accent text-xs">← active</span>
                </label>
                <button onClick={fetchOllamaModels} className="text-xs text-accent hover:underline">
                  {ollamaStatus === "loading" ? "Detecting..." : "Refresh"}
                </button>
              </div>
              {ollamaStatus === "error" && (
                <p className="text-danger text-xs mb-2">
                  Ollama not reachable at localhost:11434. Make sure it's running.
                </p>
              )}
              {ollamaModels.length > 0 ? (
                <select
                  value={localOllamaModel}
                  onChange={(e) => setLocalOllamaModel(e.target.value)}
                  className="w-full px-3 py-2.5 rounded-xl border border-border bg-bg text-text text-sm focus:outline-none focus:border-accent/50 font-mono"
                >
                  {ollamaModels.map((m) => (
                    <option key={m} value={m}>{m}</option>
                  ))}
                </select>
              ) : (
                <input
                  type="text"
                  value={localOllamaModel}
                  onChange={(e) => setLocalOllamaModel(e.target.value)}
                  placeholder="llama3.2"
                  className="w-full px-3 py-2.5 rounded-xl border border-border bg-bg text-text text-sm placeholder:text-muted focus:outline-none focus:border-accent/50 font-mono"
                />
              )}
              <p className="text-muted text-xs mt-1.5">
                Pull new models with <span className="font-mono text-accent">ollama pull modelname</span>
              </p>
            </div>
          )}

          {/* Gemini Key */}
          <div>
            <label className="block text-text text-sm font-medium mb-1">
              Gemini API Key
              {localProvider === "gemini" && <span className="ml-2 text-accent text-xs">← active</span>}
            </label>
            <p className="text-muted text-xs mb-2">
              Free at <span className="text-accent">aistudio.google.com</span> → Get API Key
            </p>
            <div className="relative">
              <input
                type={showGeminiKey ? "text" : "password"}
                value={localGeminiKey}
                onChange={(e) => setLocalGeminiKey(e.target.value)}
                placeholder="AIza..."
                className="w-full px-3 py-2.5 pr-10 rounded-xl border border-border bg-bg text-text text-sm placeholder:text-muted focus:outline-none focus:border-accent/50 font-mono"
              />
              <button type="button" onClick={() => setShowGeminiKey((v) => !v)} className="absolute right-3 top-1/2 -translate-y-1/2 text-muted hover:text-text transition-colors">
                <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                  {showGeminiKey
                    ? <><path d="M17.94 17.94A10.07 10.07 0 0 1 12 20c-7 0-11-8-11-8a18.45 18.45 0 0 1 5.06-5.94"/><path d="M9.9 4.24A9.12 9.12 0 0 1 12 4c7 0 11 8 11 8a18.5 18.5 0 0 1-2.16 3.19"/><line x1="1" y1="1" x2="23" y2="23"/></>
                    : <><path d="M1 12s4-8 11-8 11 8 11 8-4 8-11 8-11-8-11-8z"/><circle cx="12" cy="12" r="3"/></>
                  }
                </svg>
              </button>
            </div>
          </div>

          {/* Claude Key */}
          <div>
            <label className="block text-text text-sm font-medium mb-1">
              Claude API Key
              {localProvider === "claude" && <span className="ml-2 text-accent text-xs">← active</span>}
            </label>
            <p className="text-muted text-xs mb-2">
              From <span className="text-accent">console.anthropic.com</span> → API Keys
            </p>
            <div className="relative">
              <input
                type={showClaudeKey ? "text" : "password"}
                value={localClaudeKey}
                onChange={(e) => setLocalClaudeKey(e.target.value)}
                placeholder="sk-ant-..."
                className="w-full px-3 py-2.5 pr-10 rounded-xl border border-border bg-bg text-text text-sm placeholder:text-muted focus:outline-none focus:border-accent/50 font-mono"
              />
              <button type="button" onClick={() => setShowClaudeKey((v) => !v)} className="absolute right-3 top-1/2 -translate-y-1/2 text-muted hover:text-text transition-colors">
                <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                  {showClaudeKey
                    ? <><path d="M17.94 17.94A10.07 10.07 0 0 1 12 20c-7 0-11-8-11-8a18.45 18.45 0 0 1 5.06-5.94"/><path d="M9.9 4.24A9.12 9.12 0 0 1 12 4c7 0 11 8 11 8a18.5 18.5 0 0 1-2.16 3.19"/><line x1="1" y1="1" x2="23" y2="23"/></>
                    : <><path d="M1 12s4-8 11-8 11 8 11 8-4 8-11 8-11-8-11-8z"/><circle cx="12" cy="12" r="3"/></>
                  }
                </svg>
              </button>
            </div>
          </div>

          {/* Day start hour */}
          <div>
            <label className="block text-text text-sm font-medium mb-1">Day Start Hour</label>
            <p className="text-muted text-xs mb-2">Tasks before this hour count toward the previous day.</p>
            <div className="flex items-center gap-3">
              <input type="range" min="0" max="12" value={localHour} onChange={(e) => setLocalHour(Number(e.target.value))} className="flex-1" style={{ accentColor: "rgb(var(--color-accent))" }} />
              <span className="font-mono text-accent text-sm w-12 text-right">
                {localHour === 0 ? "12am" : `${localHour}am`}
              </span>
            </div>
          </div>

          {/* Logs */}
          <div>
            <div className="flex items-center justify-between mb-2">
              <label className="text-text text-sm font-medium">App Logs</label>
              <button onClick={handleShowLogs} className="text-xs text-accent hover:underline">
                View logs
              </button>
            </div>
            {showLogs && (
              <div className="rounded-xl border border-border bg-bg overflow-hidden">
                <div className="max-h-48 overflow-y-auto">
                  {logs.length === 0 ? (
                    <p className="text-muted text-xs px-3 py-2">No logs yet.</p>
                  ) : (
                    logs.map((log) => (
                      <div key={log.id} className={`px-3 py-1.5 border-b border-border/50 last:border-0 ${
                        log.level === "error" ? "bg-danger/5" :
                        log.level === "warn" ? "bg-accent/5" : ""
                      }`}>
                        <div className="flex items-center gap-2">
                          <span className={`text-[10px] font-bold uppercase ${
                            log.level === "error" ? "text-danger" :
                            log.level === "warn" ? "text-accent" : "text-muted"
                          }`}>{log.level}</span>
                          <span className="text-muted text-[10px]">{log.context}</span>
                          <span className="text-[10px] text-muted ml-auto">{log.created_at?.slice(11, 19)}</span>
                        </div>
                        <p className="text-text-dim text-xs mt-0.5">{log.message}</p>
                        {log.detail && (
                          <p className="text-muted text-[10px] mt-0.5 truncate">{log.detail.slice(0, 120)}</p>
                        )}
                      </div>
                    ))
                  )}
                </div>
              </div>
            )}
          </div>

          <div className="rounded-xl border border-border bg-bg px-4 py-3">
            <p className="text-muted text-xs leading-relaxed">
              <strong className="text-text-dim">Personal Tracker</strong> v0.2.0 · Tauri + React · SQLite · AI by Gemini / Claude
            </p>
          </div>
        </div>

        <div className="flex gap-2 px-6 pb-5 pt-2">
          <button onClick={onClose} className="flex-1 py-2.5 rounded-xl border border-border text-muted hover:text-text text-sm transition-colors">Cancel</button>
          <button onClick={handleSave} className="flex-1 py-2.5 rounded-xl bg-accent text-bg text-sm font-semibold hover:bg-accent-hover transition-colors">
            {saved ? "Saved ✓" : "Save"}
          </button>
        </div>
      </div>
    </div>
  );
}
