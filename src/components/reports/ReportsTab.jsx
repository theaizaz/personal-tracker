import { useState, useEffect } from "react";
import { getWeeklyStats, getStreakForGoal } from "../../hooks/useDb.js";
import { formatHM } from "../../utils/time.js";
import { callAI } from "../../utils/aiService.js";

const REPORT_SYSTEM = `You are a personal productivity coach. Generate an insightful, motivating progress report based on the user's tracking data. Be specific, data-driven, and actionable. Use markdown formatting with headers and bullet points. Keep it under 400 words.`;

function MarkdownText({ text }) {
  // Simple markdown renderer for bold, headers, bullets
  const lines = text.split("\n");
  return (
    <div className="text-text-dim text-sm leading-relaxed space-y-1">
      {lines.map((line, i) => {
        if (line.startsWith("## ")) {
          return <h3 key={i} className="text-text font-semibold text-base mt-4 mb-1">{line.slice(3)}</h3>;
        }
        if (line.startsWith("# ")) {
          return <h2 key={i} className="text-text font-bold text-lg mt-4 mb-1">{line.slice(2)}</h2>;
        }
        if (line.startsWith("**") && line.endsWith("**")) {
          return <p key={i} className="text-text font-semibold">{line.slice(2, -2)}</p>;
        }
        if (line.startsWith("- ") || line.startsWith("* ")) {
          const content = line.slice(2).replace(/\*\*(.*?)\*\*/g, "$1");
          return (
            <div key={i} className="flex gap-2">
              <span className="text-accent mt-0.5 flex-shrink-0">·</span>
              <p>{content}</p>
            </div>
          );
        }
        if (line.trim() === "") return <div key={i} className="h-1" />;

        const formatted = line.replace(/\*\*(.*?)\*\*/g, (_, m) => `<strong class="text-text">${m}</strong>`);
        return <p key={i} dangerouslySetInnerHTML={{ __html: formatted }} />;
      })}
    </div>
  );
}

function StatCard({ label, value, sub }) {
  return (
    <div className="rounded-xl border border-border bg-surface px-4 py-3 text-center">
      <p className="font-mono text-accent text-xl font-bold leading-none">{value}</p>
      {sub && <p className="text-text-dim text-xs mt-0.5">{sub}</p>}
      <p className="text-muted text-[10px] mt-1">{label}</p>
    </div>
  );
}

export default function ReportsTab({ aiConfig, addToast }) {
  const [stats, setStats] = useState([]);
  const [streaks, setStreaks] = useState({});
  const [loading, setLoading] = useState(true);
  const [report, setReport] = useState("");
  const [generating, setGenerating] = useState(false);
  const [period, setPeriod] = useState("weekly");

  useEffect(() => {
    async function load() {
      setLoading(true);
      const weekly = await getWeeklyStats();
      setStats(weekly);
      const sk = {};
      await Promise.all(weekly.map(async (s) => {
        sk[s.id] = await getStreakForGoal(s.id);
      }));
      setStreaks(sk);
      setLoading(false);
    }
    load();
  }, []);

  async function handleGenerate() {
    const { provider, claudeKey, geminiKey } = aiConfig;
    if ((provider === "gemini" && !geminiKey) || (provider === "claude" && !claudeKey)) {
      addToast(`Add your ${provider === "gemini" ? "Gemini" : "Claude"} API key in Settings first`, "error");
      return;
    }
    setGenerating(true);
    setReport("");
    try {
      const summary = stats.map((s) => {
        const streak = streaks[s.id] || { current: 0, longest: 0 };
        return `Goal: ${s.emoji} ${s.title}
  - Time this week: ${formatHM(s.week_seconds || 0)}
  - Target: ${s.daily_minutes}m/day (${s.daily_minutes * 7}m/week)
  - Active days: ${s.active_days}/7
  - Tasks done this week: ${s.tasks_done}
  - Current streak: ${streak.current} days
  - Longest streak: ${streak.longest} days`;
      }).join("\n\n");

      const prompt = `Generate a ${period} progress report for this user:\n\n${summary || "No data yet."}\n\nInclude:\n1. **Overview** - key highlights\n2. **Goal Breakdown** - per-goal analysis\n3. **Insights** - patterns you notice\n4. **Next Steps** - 2-3 actionable recommendations`;
      const text = await callAI({ ...aiConfig, systemPrompt: REPORT_SYSTEM, messages: [{ role: "user", content: prompt }], maxTokens: 1024 });
      setReport(text);
    } catch (e) {
      addToast("Error: " + e.message, "error");
    } finally {
      setGenerating(false);
    }
  }

  if (loading) {
    return (
      <div className="flex items-center justify-center h-64">
        <div className="w-6 h-6 border-2 border-accent border-t-transparent rounded-full animate-spin" />
      </div>
    );
  }

  const totalWeekSecs = stats.reduce((s, r) => s + (r.week_seconds || 0), 0);
  const totalTasksDone = stats.reduce((s, r) => s + (r.tasks_done || 0), 0);
  const activeDaysSet = new Set(stats.flatMap((s) => Array(s.active_days).fill(s.id)));
  const bestStreak = Math.max(...Object.values(streaks).map((s) => s.current), 0);

  return (
    <div className="max-w-3xl mx-auto px-6 py-6 animate-fade-in">
      <div className="flex items-center justify-between mb-6">
        <div>
          <h1 className="text-text font-semibold text-2xl leading-none">Reports</h1>
          <p className="text-muted text-sm mt-1">AI-generated progress summaries</p>
        </div>
        <div className="flex gap-2">
          <div className="flex rounded-xl border border-border overflow-hidden">
            {["weekly", "monthly"].map((p) => (
              <button
                key={p}
                onClick={() => setPeriod(p)}
                className={`px-3 py-1.5 text-xs font-medium transition-colors capitalize ${
                  period === p ? "bg-accent text-bg" : "text-muted hover:text-text bg-surface"
                }`}
              >
                {p}
              </button>
            ))}
          </div>
          <button
            onClick={handleGenerate}
            disabled={generating}
            className="flex items-center gap-2 px-4 py-2 rounded-xl bg-accent text-bg text-sm font-medium disabled:opacity-50 hover:bg-accent-hover transition-colors"
          >
            {generating ? (
              <>
                <div className="w-3.5 h-3.5 border-2 border-bg border-t-transparent rounded-full animate-spin" />
                Generating...
              </>
            ) : (
              <>
                <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                  <path d="M21 15a2 2 0 0 1-2 2H7l-4 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2z"/>
                </svg>
                Generate Report
              </>
            )}
          </button>
        </div>
      </div>

      {/* Summary stats */}
      <div className="grid grid-cols-2 md:grid-cols-4 gap-3 mb-6">
        <StatCard label="Time this week" value={formatHM(totalWeekSecs) || "0m"} />
        <StatCard label="Tasks done" value={String(totalTasksDone)} sub="this week" />
        <StatCard label="Best streak" value={`${bestStreak}d`} sub="current" />
        <StatCard label="Active goals" value={String(stats.length)} />
      </div>

      {/* Per-goal week stats */}
      {stats.length > 0 && (
        <div className="rounded-2xl border border-border bg-surface overflow-hidden mb-6">
          <div className="px-4 py-3 border-b border-border">
            <h2 className="text-text font-semibold text-sm">This Week</h2>
          </div>
          <div className="divide-y divide-border">
            {stats.map((s) => {
              const target = s.daily_minutes * 7 * 60;
              const pct = target > 0 ? Math.min(100, Math.round(((s.week_seconds || 0) / target) * 100)) : 0;
              const streak = streaks[s.id] || { current: 0 };
              return (
                <div key={s.id} className="px-4 py-3">
                  <div className="flex items-center justify-between mb-1.5">
                    <div className="flex items-center gap-2">
                      <span className="text-base">{s.emoji}</span>
                      <span className="text-text text-sm font-medium">{s.title}</span>
                    </div>
                    <div className="flex items-center gap-3 text-xs">
                      {streak.current > 0 && (
                        <span className="text-accent font-mono">🔥 {streak.current}d</span>
                      )}
                      <span className="text-muted">{s.active_days}/7 days</span>
                      <span className="font-mono text-text-dim font-medium">{formatHM(s.week_seconds || 0)}</span>
                    </div>
                  </div>
                  <div className="w-full h-1.5 bg-border rounded-full overflow-hidden">
                    <div
                      className="h-full rounded-full transition-all"
                      style={{ width: `${pct}%`, backgroundColor: s.color || "#f59e0b" }}
                    />
                  </div>
                  <p className="text-muted text-[10px] mt-0.5">{pct}% of weekly target</p>
                </div>
              );
            })}
          </div>
        </div>
      )}

      {/* AI Report */}
      {report ? (
        <div className="rounded-2xl border border-border bg-surface px-5 py-5">
          <div className="flex items-center gap-2 mb-4">
            <div className="w-6 h-6 rounded-lg bg-accent/20 flex items-center justify-center">
              <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="#f59e0b" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                <path d="M21 15a2 2 0 0 1-2 2H7l-4 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2z"/>
              </svg>
            </div>
            <h2 className="text-text font-semibold text-sm">AI {period.charAt(0).toUpperCase() + period.slice(1)} Report</h2>
          </div>
          <MarkdownText text={report} />
        </div>
      ) : stats.length === 0 ? (
        <div className="flex flex-col items-center py-12 gap-4 text-center">
          <div className="w-14 h-14 rounded-2xl border border-border flex items-center justify-center text-2xl">📋</div>
          <div>
            <p className="text-text font-medium mb-1">No data yet</p>
            <p className="text-muted text-sm">Start tracking time on your goals to see reports here.</p>
          </div>
        </div>
      ) : (
        <div className="rounded-xl border border-border/50 bg-surface/50 px-5 py-8 text-center">
          <p className="text-muted text-sm">Click <strong className="text-text-dim">Generate Report</strong> for an AI-powered analysis of your progress.</p>
        </div>
      )}
    </div>
  );
}
