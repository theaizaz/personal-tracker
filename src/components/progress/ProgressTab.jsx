import { useState, useEffect } from "react";
import { getGoals, getStreakForGoal, getHeatmapData, getTotalTimePerGoal, getGoalProgress } from "../../hooks/useDb.js";
import { formatHM } from "../../utils/time.js";

function Heatmap({ data, days = 90 }) {
  // Build a map of day_key -> seconds
  const map = {};
  data.forEach(({ day_key, seconds }) => { map[day_key] = seconds; });

  // Generate past N days
  const cells = [];
  const now = new Date();
  const max = Math.max(...data.map((d) => d.seconds), 1);

  for (let i = days - 1; i >= 0; i--) {
    const d = new Date(now.getTime() - i * 86400000);
    const key = d.toISOString().slice(0, 10);
    const secs = map[key] || 0;
    const intensity = secs > 0 ? Math.max(0.15, secs / max) : 0;
    cells.push({ key, secs, intensity });
  }

  // Group into weeks (columns)
  const weeks = [];
  for (let i = 0; i < cells.length; i += 7) {
    weeks.push(cells.slice(i, i + 7));
  }

  return (
    <div className="flex gap-0.5 flex-wrap">
      {weeks.map((week, wi) => (
        <div key={wi} className="flex flex-col gap-0.5">
          {week.map(({ key, secs, intensity }) => (
            <div
              key={key}
              className="w-3 h-3 rounded-sm transition-all"
              style={{
                backgroundColor: secs > 0
                  ? `rgba(245, 158, 11, ${intensity})`
                  : "rgba(34, 34, 34, 1)",
              }}
              title={`${key}: ${secs > 0 ? formatHM(secs) : "No activity"}`}
            />
          ))}
        </div>
      ))}
    </div>
  );
}

function StreakBadge({ current, longest }) {
  return (
    <div className="flex gap-3">
      <div className="text-center">
        <p className="font-mono text-accent text-2xl font-bold leading-none">{current}</p>
        <p className="text-muted text-[10px] mt-1">current streak</p>
      </div>
      <div className="w-px bg-border" />
      <div className="text-center">
        <p className="font-mono text-text-dim text-2xl font-bold leading-none">{longest}</p>
        <p className="text-muted text-[10px] mt-1">longest</p>
      </div>
    </div>
  );
}

function GoalProgressCard({ goal, streak, heatmap, progress, totalTime }) {
  const pct = progress.total > 0 ? Math.round((progress.done / progress.total) * 100) : 0;

  return (
    <div className="rounded-2xl border border-border bg-surface p-5">
      <div className="flex items-start gap-3 mb-4">
        <span className="text-2xl">{goal.emoji}</span>
        <div className="flex-1 min-w-0">
          <h3 className="text-text font-semibold text-base">{goal.title}</h3>
          <div className="flex items-center gap-3 mt-1">
            <div className="flex-1 h-1.5 bg-border rounded-full overflow-hidden">
              <div
                className="h-full rounded-full"
                style={{ width: `${pct}%`, backgroundColor: goal.color || "#f59e0b" }}
              />
            </div>
            <span className="font-mono text-xs font-bold" style={{ color: goal.color || "#f59e0b" }}>
              {pct}%
            </span>
          </div>
        </div>
        <div className="text-right flex-shrink-0">
          <p className="font-mono text-accent text-sm font-bold">{formatHM(totalTime)}</p>
          <p className="text-muted text-[10px]">total time</p>
        </div>
      </div>

      <div className="flex items-start justify-between gap-6">
        <div className="flex-1 min-w-0">
          <p className="text-muted text-[10px] font-medium uppercase tracking-wide mb-2">Last 90 days</p>
          <Heatmap data={heatmap} days={90} />
        </div>
        <div className="flex-shrink-0">
          <p className="text-muted text-[10px] font-medium uppercase tracking-wide mb-2">Streak</p>
          <StreakBadge current={streak.current} longest={streak.longest} />
        </div>
      </div>
    </div>
  );
}

export default function ProgressTab() {
  const [goals, setGoals] = useState([]);
  const [data, setData] = useState({});
  const [timeData, setTimeData] = useState([]);
  const [loading, setLoading] = useState(true);
  const [summary, setSummary] = useState({ totalTime: 0, activeGoals: 0, totalTasks: 0, doneTasks: 0 });

  useEffect(() => {
    async function load() {
      setLoading(true);
      const gs = await getGoals();
      const active = gs.filter((g) => g.status === "active");
      setGoals(active);

      const allTimeData = await getTotalTimePerGoal(365);
      const timeMap = {};
      allTimeData.forEach((r) => { timeMap[r.id] = r.total_seconds; });

      let totalTime = 0;
      let totalTasks = 0;
      let doneTasks = 0;

      const d = {};
      await Promise.all(active.map(async (g) => {
        const [streak, heatmap, progress] = await Promise.all([
          getStreakForGoal(g.id),
          getHeatmapData(g.id, 90),
          getGoalProgress(g.id),
        ]);
        d[g.id] = { streak, heatmap, progress };
        totalTime += timeMap[g.id] || 0;
        totalTasks += progress.total || 0;
        doneTasks += progress.done || 0;
      }));

      setData(d);
      setTimeData(allTimeData);
      setSummary({ totalTime, activeGoals: active.length, totalTasks, doneTasks });
      setLoading(false);
    }
    load();
  }, []);

  if (loading) {
    return (
      <div className="flex items-center justify-center h-64">
        <div className="w-6 h-6 border-2 border-accent border-t-transparent rounded-full animate-spin" />
      </div>
    );
  }

  const overallPct = summary.totalTasks > 0
    ? Math.round((summary.doneTasks / summary.totalTasks) * 100)
    : 0;

  return (
    <div className="max-w-4xl mx-auto px-6 py-6 animate-fade-in">
      <div className="mb-6">
        <h1 className="text-text font-semibold text-2xl leading-none">Progress</h1>
        <p className="text-muted text-sm mt-1">Consistency and time tracking</p>
      </div>

      {/* Overall stats */}
      <div className="grid grid-cols-2 md:grid-cols-4 gap-3 mb-6">
        {[
          { label: "Total time", value: formatHM(summary.totalTime) || "0m" },
          { label: "Active goals", value: String(summary.activeGoals) },
          { label: "Tasks done", value: `${summary.doneTasks}/${summary.totalTasks}` },
          { label: "Overall", value: `${overallPct}%` },
        ].map(({ label, value }) => (
          <div key={label} className="rounded-xl border border-border bg-surface px-4 py-3 text-center">
            <p className="font-mono text-accent text-xl font-bold leading-none">{value}</p>
            <p className="text-muted text-xs mt-1.5">{label}</p>
          </div>
        ))}
      </div>

      {goals.length === 0 ? (
        <div className="flex flex-col items-center py-16 gap-4 text-center">
          <div className="w-16 h-16 rounded-2xl border border-border flex items-center justify-center text-2xl">📊</div>
          <div>
            <p className="text-text font-medium mb-1">No active goals</p>
            <p className="text-muted text-sm">Create goals in the AI Chat to start tracking progress.</p>
          </div>
        </div>
      ) : (
        <div className="flex flex-col gap-4">
          {goals.map((goal) => (
            <GoalProgressCard
              key={goal.id}
              goal={goal}
              streak={data[goal.id]?.streak || { current: 0, longest: 0 }}
              heatmap={data[goal.id]?.heatmap || []}
              progress={data[goal.id]?.progress || { total: 0, done: 0 }}
              totalTime={timeData.find((t) => t.id === goal.id)?.total_seconds || 0}
            />
          ))}
        </div>
      )}
    </div>
  );
}
