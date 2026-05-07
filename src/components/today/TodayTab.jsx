import { useState, useEffect } from "react";
import {
  getTodayTasks, getTodaySessions, getUpcomingTasks,
  completeTask, deleteTask, createTask, autoScheduleDay,
  getGoals,
} from "../../hooks/useDb.js";
import { formatHM, friendlyDate } from "../../utils/time.js";
import { callAI } from "../../utils/aiService.js";
import TaskTimer from "./TaskTimer.jsx";

function DailyStats({ dayKey, sessions }) {
  const totalSecs = sessions.reduce((s, r) => s + (r.duration_seconds || 0), 0);
  const done = sessions.filter((s) => s.ended_at).length;

  return (
    <div className="grid grid-cols-3 gap-3 mb-6">
      {[
        { label: "Time today", value: formatHM(totalSecs) || "0m" },
        { label: "Sessions", value: String(done) },
        { label: "Date", value: dayKey },
      ].map(({ label, value }) => (
        <div key={label} className="rounded-xl border border-border bg-surface px-4 py-3 text-center">
          <p className="font-mono text-accent text-lg font-bold leading-none">{value}</p>
          <p className="text-muted text-xs mt-1.5">{label}</p>
        </div>
      ))}
    </div>
  );
}

export default function TodayTab({ dayKey, addToast, timer, dayStartHour, aiConfig, onThemeChange }) {
  const [tasks, setTasks] = useState([]);
  const [upcoming, setUpcoming] = useState([]);
  const [sessions, setSessions] = useState([]);
  const [goals, setGoals] = useState([]);
  const [loading, setLoading] = useState(true);
  const [quickAdd, setQuickAdd] = useState("");
  const [quickGoalId, setQuickGoalId] = useState("");
  const [showQuickAdd, setShowQuickAdd] = useState(false);

  async function load() {
    setLoading(true);
    await autoScheduleDay(dayKey, dayStartHour);
    const [t, s, u, g] = await Promise.all([
      getTodayTasks(dayKey),
      getTodaySessions(dayKey),
      getUpcomingTasks(dayKey, 7),
      getGoals(),
    ]);
    setTasks(t);
    setSessions(s);
    setUpcoming(u);
    setGoals(g.filter((g) => g.status === "active"));
    setLoading(false);
  }

  useEffect(() => { load(); }, [dayKey]);

  useEffect(() => {
    const id = setInterval(async () => {
      const s = await getTodaySessions(dayKey);
      setSessions(s);
    }, 30000);
    return () => clearInterval(id);
  }, [dayKey]);

  async function handleComplete(task) {
    if (timer.activeTaskId === task.id) await timer.stop();
    await completeTask(task.id);

    const updatedTasks = tasks.map((t) => t.id === task.id ? { ...t, completed: 1 } : t);
    setTasks(updatedTasks);

    const doneCount = updatedTasks.filter((t) => t.completed).length;
    const total = updatedTasks.length;
    onThemeChange?.(total > 0 ? doneCount / total : 0);

    try {
      const reward = await callAI({
        ...aiConfig,
        systemPrompt: "You are an enthusiastic personal coach. Give ONE short celebratory message (1 sentence max) for completing a task. Start with a single relevant emoji. Be energetic and specific to what was accomplished.",
        messages: [{ role: "user", content: `I just completed: "${task.title}"` }],
        maxTokens: 80,
      });
      addToast(reward?.trim() || `✅ "${task.title}" — keep it up!`, "reward");
    } catch {
      addToast(`✅ "${task.title}" — keep it up!`, "reward");
    }
  }

  async function handleDelete(taskId) {
    if (timer.activeTaskId === taskId) await timer.stop();
    await deleteTask(taskId);
    setTasks((prev) => prev.filter((t) => t.id !== taskId));
  }

  async function handleQuickAdd(e) {
    e.preventDefault();
    if (!quickAdd.trim()) return;
    await createTask({
      title: quickAdd.trim(),
      goal_id: quickGoalId ? Number(quickGoalId) : null,
      scheduled_date: dayKey,
      estimated_minutes: 30,
    });
    await autoScheduleDay(dayKey, dayStartHour);
    setQuickAdd("");
    setQuickGoalId("");
    setShowQuickAdd(false);
    await load();
    addToast("Task added for today");
  }

  if (loading) {
    return (
      <div className="flex items-center justify-center h-64">
        <div className="w-6 h-6 border-2 border-accent border-t-transparent rounded-full animate-spin" />
      </div>
    );
  }

  const active = tasks.filter((t) => !t.completed);
  const completed = tasks.filter((t) => t.completed);
  const runningTask = active.find((t) => t.id === timer.runningId || t.id === timer.activeTaskId);
  const idleTasks = active.filter((t) => t.id !== runningTask?.id);

  // Group upcoming by date
  const upcomingByDate = upcoming.reduce((acc, t) => {
    if (!acc[t.scheduled_date]) acc[t.scheduled_date] = [];
    acc[t.scheduled_date].push(t);
    return acc;
  }, {});

  return (
    <div className="max-w-3xl mx-auto px-6 py-6 animate-fade-in">
      <div className="mb-6">
        <h1 className="text-text font-semibold text-2xl leading-none">Today</h1>
        <p className="text-muted text-sm mt-1">{dayKey}</p>
      </div>

      <DailyStats dayKey={dayKey} sessions={sessions} />

      {tasks.length === 0 && upcoming.length === 0 ? (
        <div className="flex flex-col items-center py-16 gap-4 text-center">
          <div className="w-16 h-16 rounded-2xl border border-border flex items-center justify-center text-2xl">📅</div>
          <div>
            <p className="text-text font-medium mb-1">No tasks for today</p>
            <p className="text-muted text-sm">Use the AI Chat tab to create a goal with a personalized plan.</p>
          </div>
        </div>
      ) : (
        <div className="flex flex-col gap-3">
          {runningTask && (
            <TaskTimer
              key={runningTask.id}
              task={runningTask}
              timer={timer}
              onComplete={handleComplete}
              onDelete={handleDelete}
              onTimeChange={load}
            />
          )}

          {idleTasks.length > 0 && (
            <div className="flex flex-col gap-2">
              {idleTasks.map((task) => (
                <TaskTimer
                  key={task.id}
                  task={task}
                  timer={timer}
                  onComplete={handleComplete}
                  onDelete={handleDelete}
                  onTimeChange={load}
                />
              ))}
            </div>
          )}

          {completed.length > 0 && (
            <div className="mt-2">
              <p className="text-muted text-xs font-medium uppercase tracking-wide mb-2">
                Completed ({completed.length})
              </p>
              <div className="flex flex-col gap-2">
                {completed.map((task) => (
                  <TaskTimer
                    key={task.id}
                    task={task}
                    timer={timer}
                    onComplete={handleComplete}
                    onDelete={handleDelete}
                    onTimeChange={load}
                  />
                ))}
              </div>
            </div>
          )}
        </div>
      )}

      {/* Quick-add task */}
      <div className="mt-5">
        {showQuickAdd ? (
          <form onSubmit={handleQuickAdd} className="rounded-xl border border-accent/30 bg-surface p-4 flex flex-col gap-3">
            <p className="text-text text-sm font-medium">Add task for today</p>
            <input
              autoFocus
              value={quickAdd}
              onChange={(e) => setQuickAdd(e.target.value)}
              placeholder="What do you need to do?"
              className="w-full px-3 py-2 rounded-lg border border-border bg-bg text-text text-sm placeholder:text-muted focus:outline-none focus:border-accent/50"
            />
            {goals.length > 0 && (
              <select
                value={quickGoalId}
                onChange={(e) => setQuickGoalId(e.target.value)}
                className="w-full px-3 py-2 rounded-lg border border-border bg-bg text-text text-sm focus:outline-none focus:border-accent/50"
              >
                <option value="">No goal (standalone task)</option>
                {goals.map((g) => (
                  <option key={g.id} value={g.id}>{g.emoji} {g.title}</option>
                ))}
              </select>
            )}
            <div className="flex gap-2">
              <button type="submit" className="flex-1 py-2 rounded-lg bg-accent text-bg text-sm font-medium">Add</button>
              <button type="button" onClick={() => setShowQuickAdd(false)} className="px-4 py-2 rounded-lg border border-border text-muted text-sm">Cancel</button>
            </div>
          </form>
        ) : (
          <button
            onClick={() => setShowQuickAdd(true)}
            className="flex items-center gap-2 text-muted hover:text-text text-sm transition-colors py-1"
          >
            <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
              <line x1="12" y1="5" x2="12" y2="19"/><line x1="5" y1="12" x2="19" y2="12"/>
            </svg>
            Add task for today
          </button>
        )}
      </div>

      {/* Upcoming tasks */}
      {Object.keys(upcomingByDate).length > 0 && (
        <div className="mt-8">
          <h2 className="text-text font-semibold text-base mb-4">Upcoming</h2>
          <div className="flex flex-col gap-5">
            {Object.entries(upcomingByDate).map(([date, dateTasks]) => (
              <div key={date}>
                <p className="text-muted text-xs font-medium uppercase tracking-wide mb-2">
                  {friendlyDate(date)} · {date}
                </p>
                <div className="flex flex-col gap-1.5">
                  {dateTasks.map((task) => (
                    <div key={task.id} className="flex items-center gap-3 px-4 py-2.5 rounded-xl border border-border bg-surface">
                      <div
                        className="w-2 h-2 rounded-full flex-shrink-0"
                        style={{ backgroundColor: task.goal_color || "#f59e0b" }}
                      />
                      <div className="flex-1 min-w-0">
                        <p className="text-text text-sm truncate">{task.title}</p>
                        {task.goal_title && (
                          <p className="text-muted text-xs">{task.goal_emoji} {task.goal_title}</p>
                        )}
                      </div>
                      <div className="flex items-center gap-2 flex-shrink-0">
                        {task.scheduled_time && (
                          <span className="font-mono text-xs text-accent bg-accent/10 px-2 py-0.5 rounded-md">
                            {formatTime12Inline(task.scheduled_time)}
                          </span>
                        )}
                        <span className="text-muted text-xs">{task.estimated_minutes}m</span>
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}

function formatTime12Inline(hhmm) {
  if (!hhmm) return "";
  const [h, m] = hhmm.split(":").map(Number);
  const ampm = h >= 12 ? "PM" : "AM";
  return `${h % 12 || 12}:${String(m).padStart(2, "0")} ${ampm}`;
}
