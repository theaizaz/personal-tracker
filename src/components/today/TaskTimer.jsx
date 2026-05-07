import { useState } from "react";
import { formatMMSS } from "../../utils/time.js";
import { updateTaskTime } from "../../hooks/useDb.js";

function TimeTag({ task, onTimeChange }) {
  const [editing, setEditing] = useState(false);

  function fmt(hhmm) {
    if (!hhmm) return null;
    const [h, m] = hhmm.split(":").map(Number);
    return `${h % 12 || 12}:${String(m).padStart(2, "0")} ${h >= 12 ? "PM" : "AM"}`;
  }

  async function handleChange(e) {
    await updateTaskTime(task.id, e.target.value || null);
    setEditing(false);
    onTimeChange?.();
  }

  if (editing) {
    return (
      <input
        autoFocus
        type="time"
        defaultValue={task.scheduled_time || ""}
        onBlur={handleChange}
        onChange={handleChange}
        className="font-mono text-xs bg-bg border border-accent/40 text-text rounded px-1.5 py-0.5 w-28 focus:outline-none"
      />
    );
  }

  if (!task.scheduled_time) {
    return (
      <button
        onClick={() => setEditing(true)}
        className="text-xs text-muted hover:text-accent transition-colors px-1"
        title="Set time"
      >+ time</button>
    );
  }

  return (
    <button
      onClick={() => setEditing(true)}
      className="font-mono text-xs text-accent bg-accent/10 hover:bg-accent/20 px-2 py-0.5 rounded-md transition-colors"
      title="Change time"
    >
      {fmt(task.scheduled_time)}
    </button>
  );
}

export default function TaskTimer({ task, timer, onComplete, onDelete, onTimeChange }) {
  const isRunning = timer.runningId === task.id;
  const isActive = timer.activeTaskId === task.id;
  const isPaused = isActive && !isRunning;
  const elapsed = isActive ? timer.elapsed : 0;
  const estSecs = (task.estimated_minutes || 30) * 60;
  const pct = Math.min(100, estSecs > 0 ? (elapsed / estSecs) * 100 : 0);

  if (task.completed) {
    return (
      <div className="flex items-center gap-3 px-4 py-3 rounded-xl border border-border bg-surface opacity-60">
        <div className="w-5 h-5 rounded-full bg-success/20 flex items-center justify-center flex-shrink-0">
          <svg width="10" height="10" viewBox="0 0 24 24" fill="none" stroke="#10b981" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round">
            <polyline points="20 6 9 17 4 12"/>
          </svg>
        </div>
        <div className="flex-1 min-w-0">
          <p className="text-text-dim text-sm line-through truncate">{task.title}</p>
        </div>
        {task.goal_emoji && (
          <span className="text-xs text-muted">{task.goal_emoji} {task.goal_title}</span>
        )}
      </div>
    );
  }

  if (isRunning || isPaused) {
    return (
      <div className={`rounded-2xl border overflow-hidden transition-all ${
        isRunning ? "border-accent/50 bg-surface shadow-lg shadow-accent/5" : "border-border bg-surface"
      }`}>
        <div className="px-5 pt-5 pb-4">
          {task.goal_title && (
            <div className="flex items-center gap-1.5 mb-3">
              <span className="text-sm">{task.goal_emoji}</span>
              <span className="text-xs text-muted font-medium">{task.goal_title}</span>
              {isRunning && (
                <span className="ml-auto flex items-center gap-1.5 text-xs font-semibold text-accent animate-pulse-ring">
                  <span className="w-1.5 h-1.5 rounded-full bg-accent inline-block" />
                  Running
                </span>
              )}
              {isPaused && (
                <span className="ml-auto text-xs text-muted font-medium">Paused</span>
              )}
            </div>
          )}

          <h3 className="text-text font-semibold text-base mb-4 leading-snug">{task.title}</h3>

          <div className="flex items-end justify-between mb-3">
            <div>
              <p className="font-mono text-accent text-4xl font-bold leading-none">{formatMMSS(elapsed)}</p>
              <p className="text-muted text-xs mt-1">of {task.estimated_minutes}m estimated</p>
            </div>
            <div className="text-right">
              <p className="font-mono text-text-dim text-sm">{Math.round(pct)}%</p>
              <TimeTag task={task} onTimeChange={onTimeChange} />
            </div>
          </div>

          <div className="w-full h-1.5 bg-border rounded-full overflow-hidden mb-4">
            <div
              className="h-full bg-accent rounded-full transition-all duration-1000"
              style={{ width: `${pct}%` }}
            />
          </div>

          <div className="flex items-center gap-2">
            {isRunning ? (
              <button
                onClick={() => timer.pause()}
                className="flex items-center gap-2 px-4 py-2 rounded-lg border border-border text-text-dim hover:text-text text-sm font-medium transition-colors"
              >
                <svg width="13" height="13" viewBox="0 0 24 24" fill="currentColor">
                  <rect x="6" y="4" width="4" height="16"/><rect x="14" y="4" width="4" height="16"/>
                </svg>
                Pause
              </button>
            ) : (
              <button
                onClick={() => timer.resume()}
                className="flex items-center gap-2 px-4 py-2 rounded-lg bg-accent/15 text-accent hover:bg-accent/25 text-sm font-medium transition-colors"
              >
                <svg width="13" height="13" viewBox="0 0 24 24" fill="currentColor">
                  <polygon points="5 3 19 12 5 21 5 3"/>
                </svg>
                Resume
              </button>
            )}
            <button
              onClick={() => onComplete(task)}
              className="flex items-center gap-2 px-4 py-2 rounded-lg bg-success/10 text-success hover:bg-success/20 text-sm font-medium transition-colors"
            >
              <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round">
                <polyline points="20 6 9 17 4 12"/>
              </svg>
              Done
            </button>
            <button
              onClick={() => timer.stop()}
              className="ml-auto px-3 py-2 rounded-lg text-muted hover:text-danger hover:bg-danger/10 text-sm transition-colors"
            >
              Stop
            </button>
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="flex items-center gap-3 px-4 py-3 rounded-xl border border-border bg-surface hover:border-border-2 transition-all group">
      <div
        className="w-2.5 h-2.5 rounded-full flex-shrink-0"
        style={{ backgroundColor: task.goal_color || "#f59e0b" }}
      />

      <div className="flex-1 min-w-0">
        <p className="text-text text-sm font-medium truncate">{task.title}</p>
        <p className="text-muted text-xs mt-0.5">
          {task.goal_emoji} {task.goal_title} · {task.estimated_minutes}m
        </p>
      </div>

      <TimeTag task={task} onTimeChange={onTimeChange} />

      <div className="flex items-center gap-1 opacity-0 group-hover:opacity-100 transition-opacity">
        <button
          onClick={() => timer.start(task)}
          className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-accent/15 text-accent hover:bg-accent/25 text-xs font-medium transition-colors"
        >
          <svg width="11" height="11" viewBox="0 0 24 24" fill="currentColor">
            <polygon points="5 3 19 12 5 21 5 3"/>
          </svg>
          Start
        </button>
        <button
          onClick={() => onComplete(task)}
          className="w-7 h-7 flex items-center justify-center rounded-lg text-muted hover:text-success hover:bg-success/10 transition-colors"
          title="Mark done"
        >
          <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round">
            <polyline points="20 6 9 17 4 12"/>
          </svg>
        </button>
        <button
          onClick={() => onDelete(task.id)}
          className="w-7 h-7 flex items-center justify-center rounded-lg text-muted hover:text-danger hover:bg-danger/10 transition-colors"
          title="Delete"
        >
          <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
            <polyline points="3 6 5 6 21 6"/><path d="M19 6l-1 14H6L5 6"/><path d="M10 11v6"/><path d="M14 11v6"/><path d="M9 6V4h6v2"/>
          </svg>
        </button>
      </div>
    </div>
  );
}
