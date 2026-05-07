import { useState, useEffect } from "react";
import { getGoals, getGoalProgress, updateGoalStatus } from "../../hooks/useDb.js";
import GoalDetail from "./GoalDetail.jsx";

function GoalCard({ goal, progress, onClick }) {
  const pct = progress.total > 0 ? Math.round((progress.done / progress.total) * 100) : 0;

  return (
    <div
      onClick={onClick}
      className="rounded-2xl border border-border bg-surface px-5 py-4 cursor-pointer hover:border-border-2 transition-all hover:shadow-lg hover:shadow-black/20 group"
    >
      <div className="flex items-start gap-4">
        <span className="text-3xl">{goal.emoji}</span>
        <div className="flex-1 min-w-0">
          <div className="flex items-center gap-2 mb-0.5">
            <h3 className="text-text font-semibold text-base truncate">{goal.title}</h3>
            <span className={`text-[10px] px-2 py-0.5 rounded-full font-semibold uppercase tracking-wide flex-shrink-0 ${
              goal.status === "active" ? "bg-success/10 text-success" :
              goal.status === "completed" ? "bg-accent/10 text-accent" :
              "bg-border text-muted"
            }`}>{goal.status}</span>
          </div>
          {goal.description && (
            <p className="text-muted text-xs mb-2 line-clamp-1">{goal.description}</p>
          )}

          <div className="flex items-center gap-3 text-xs text-muted mb-3">
            {goal.daily_minutes && <span>⏱ {goal.daily_minutes}m/day</span>}
            {goal.target_days && <span>📆 {goal.target_days} days</span>}
          </div>

          <div className="flex items-center gap-2">
            <div className="flex-1 h-1.5 bg-border rounded-full overflow-hidden">
              <div
                className="h-full rounded-full transition-all"
                style={{ width: `${pct}%`, backgroundColor: goal.color || "#f59e0b" }}
              />
            </div>
            <span className="font-mono text-xs font-bold" style={{ color: goal.color || "#f59e0b" }}>
              {pct}%
            </span>
            <span className="text-muted text-xs">{progress.done}/{progress.total}</span>
          </div>
        </div>
        <svg
          width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor"
          strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"
          className="text-muted group-hover:text-text-dim transition-colors flex-shrink-0 mt-1"
        >
          <polyline points="9 18 15 12 9 6"/>
        </svg>
      </div>
    </div>
  );
}

export default function GoalsTab({ dayKey, addToast, initialGoalId, onGoalIdConsumed }) {
  const [goals, setGoals] = useState([]);
  const [progresses, setProgresses] = useState({});
  const [selectedGoalId, setSelectedGoalId] = useState(null);
  const [loading, setLoading] = useState(true);
  const [filter, setFilter] = useState("active");

  useEffect(() => {
    if (initialGoalId) {
      setSelectedGoalId(initialGoalId);
      onGoalIdConsumed?.();
    }
  }, [initialGoalId]);

  async function load() {
    setLoading(true);
    const gs = await getGoals();
    setGoals(gs);
    const progs = {};
    await Promise.all(gs.map(async (g) => {
      progs[g.id] = await getGoalProgress(g.id);
    }));
    setProgresses(progs);
    setLoading(false);
  }

  useEffect(() => { load(); }, []);

  if (selectedGoalId) {
    return (
      <GoalDetail
        goalId={selectedGoalId}
        dayKey={dayKey}
        addToast={addToast}
        onBack={() => { setSelectedGoalId(null); load(); }}
      />
    );
  }

  const filtered = goals.filter((g) =>
    filter === "all" ? true : g.status === filter
  );

  return (
    <div className="max-w-3xl mx-auto px-6 py-6 animate-fade-in">
      <div className="flex items-center justify-between mb-6">
        <div>
          <h1 className="text-text font-semibold text-2xl leading-none">Goals</h1>
          <p className="text-muted text-sm mt-1">{goals.length} total</p>
        </div>
      </div>

      {/* Filter tabs */}
      <div className="flex gap-1 mb-5 bg-surface rounded-xl border border-border p-1">
        {["active", "paused", "completed", "all"].map((f) => (
          <button
            key={f}
            onClick={() => setFilter(f)}
            className={`flex-1 py-1.5 text-xs font-medium rounded-lg transition-colors capitalize ${
              filter === f ? "bg-accent text-bg" : "text-muted hover:text-text"
            }`}
          >
            {f}
          </button>
        ))}
      </div>

      {loading ? (
        <div className="flex items-center justify-center h-40">
          <div className="w-6 h-6 border-2 border-accent border-t-transparent rounded-full animate-spin" />
        </div>
      ) : filtered.length === 0 ? (
        <div className="flex flex-col items-center py-16 gap-4 text-center">
          <div className="w-16 h-16 rounded-2xl border border-border flex items-center justify-center text-2xl">🎯</div>
          <div>
            <p className="text-text font-medium mb-1">No goals yet</p>
            <p className="text-muted text-sm">
              Use the <strong className="text-text-dim">AI Chat</strong> tab to create your first goal with a personalized plan.
            </p>
          </div>
        </div>
      ) : (
        <div className="flex flex-col gap-3">
          {filtered.map((goal) => (
            <GoalCard
              key={goal.id}
              goal={goal}
              progress={progresses[goal.id] || { total: 0, done: 0 }}
              onClick={() => setSelectedGoalId(goal.id)}
            />
          ))}
        </div>
      )}
    </div>
  );
}
