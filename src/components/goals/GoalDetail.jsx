import { useState, useEffect } from "react";
import {
  getGoal, getPlanForGoal, getPhasesForPlan, getTasksForGoal,
  completeTask, uncompleteTask, deleteTask, updateTaskSchedule,
  getGoalProgress, updateGoalStatus, deleteGoal, createTask
} from "../../hooks/useDb.js";
import { formatHM } from "../../utils/time.js";

function PhaseSection({ phase, tasks, dayKey, onTaskToggle, onTaskDelete, onScheduleToday }) {
  const done = tasks.filter((t) => t.completed).length;
  const pct = tasks.length > 0 ? Math.round((done / tasks.length) * 100) : 0;

  return (
    <div className="rounded-2xl border border-border bg-surface overflow-hidden mb-4">
      <div className="px-4 pt-4 pb-3 border-b border-border">
        <div className="flex items-center justify-between mb-1">
          <h3 className="text-text font-semibold text-sm">
            Phase {phase.phase_number}: {phase.title}
          </h3>
          <span className="text-xs text-muted font-mono">{done}/{tasks.length}</span>
        </div>
        {phase.description && (
          <p className="text-muted text-xs mb-2">{phase.description}</p>
        )}
        <div className="w-full h-1 bg-border rounded-full overflow-hidden">
          <div className="h-full bg-accent rounded-full transition-all" style={{ width: `${pct}%` }} />
        </div>
      </div>

      <div className="divide-y divide-border">
        {tasks.map((task) => (
          <div key={task.id} className="flex items-center gap-3 px-4 py-3 group hover:bg-surface-2 transition-colors">
            <button
              onClick={() => onTaskToggle(task)}
              className={`w-5 h-5 rounded-md border flex items-center justify-center flex-shrink-0 transition-all ${
                task.completed
                  ? "bg-success/20 border-success/40"
                  : "border-border-2 hover:border-accent/50"
              }`}
            >
              {task.completed && (
                <svg width="10" height="10" viewBox="0 0 24 24" fill="none" stroke="#10b981" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round">
                  <polyline points="20 6 9 17 4 12"/>
                </svg>
              )}
            </button>

            <div className="flex-1 min-w-0">
              <p className={`text-sm ${task.completed ? "text-muted line-through" : "text-text"}`}>
                {task.title}
              </p>
              {task.description && (
                <p className="text-muted text-xs mt-0.5 truncate">{task.description}</p>
              )}
            </div>

            <div className="flex items-center gap-1 opacity-0 group-hover:opacity-100 transition-opacity">
              <span className="text-muted text-xs mr-1">{task.estimated_minutes}m</span>
              {!task.completed && (
                <button
                  onClick={() => onScheduleToday(task)}
                  className={`px-2 py-1 rounded text-xs font-medium transition-colors ${
                    task.scheduled_date === dayKey
                      ? "bg-accent/20 text-accent"
                      : "text-muted hover:text-accent hover:bg-accent/10"
                  }`}
                  title={task.scheduled_date === dayKey ? "Scheduled for today" : "Schedule for today"}
                >
                  {task.scheduled_date === dayKey ? "📅 Today" : "+ Today"}
                </button>
              )}
              <button
                onClick={() => onTaskDelete(task.id)}
                className="w-6 h-6 flex items-center justify-center rounded text-muted hover:text-danger transition-colors"
              >
                <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                  <line x1="18" y1="6" x2="6" y2="18"/><line x1="6" y1="6" x2="18" y2="18"/>
                </svg>
              </button>
            </div>
          </div>
        ))}

        {tasks.length === 0 && (
          <p className="text-muted text-sm px-4 py-3">No tasks in this phase.</p>
        )}
      </div>
    </div>
  );
}

export default function GoalDetail({ goalId, dayKey, onBack, addToast }) {
  const [goal, setGoal] = useState(null);
  const [plan, setPlan] = useState(null);
  const [phases, setPhases] = useState([]);
  const [tasksByPhase, setTasksByPhase] = useState({});
  const [unplannedTasks, setUnplannedTasks] = useState([]);
  const [progress, setProgress] = useState({ total: 0, done: 0 });
  const [loading, setLoading] = useState(true);
  const [newTaskTitle, setNewTaskTitle] = useState("");
  const [addingTask, setAddingTask] = useState(false);

  async function load() {
    setLoading(true);
    const [g, p, prog] = await Promise.all([
      getGoal(goalId),
      getPlanForGoal(goalId),
      getGoalProgress(goalId),
    ]);
    setGoal(g);
    setPlan(p);
    setProgress(prog);

    if (p) {
      const ph = await getPhasesForPlan(p.id);
      setPhases(ph);
      const byPhase = {};
      for (const phase of ph) {
        const allTasks = await getTasksForGoal(goalId);
        byPhase[phase.id] = allTasks.filter((t) => t.phase_id === phase.id);
      }
      setTasksByPhase(byPhase);
      const allTasks = await getTasksForGoal(goalId);
      setUnplannedTasks(allTasks.filter((t) => !t.phase_id));
    } else {
      const allTasks = await getTasksForGoal(goalId);
      setUnplannedTasks(allTasks);
    }
    setLoading(false);
  }

  useEffect(() => { load(); }, [goalId]);

  async function handleTaskToggle(task) {
    if (task.completed) {
      await uncompleteTask(task.id);
    } else {
      await completeTask(task.id);
    }
    await load();
  }

  async function handleTaskDelete(taskId) {
    await deleteTask(taskId);
    await load();
  }

  async function handleScheduleToday(task) {
    const newDate = task.scheduled_date === dayKey ? null : dayKey;
    await updateTaskSchedule(task.id, newDate);
    await load();
    if (newDate) addToast(`"${task.title}" scheduled for today`);
  }

  async function handleAddTask(e) {
    e.preventDefault();
    if (!newTaskTitle.trim()) return;
    await createTask({ goal_id: goalId, title: newTaskTitle.trim(), estimated_minutes: 30 });
    setNewTaskTitle("");
    setAddingTask(false);
    await load();
  }

  async function handleArchive() {
    await updateGoalStatus(goalId, goal.status === "active" ? "paused" : "active");
    await load();
  }

  async function handleDelete() {
    if (!confirm(`Delete goal "${goal?.title}"? This will remove all tasks and sessions.`)) return;
    await deleteGoal(goalId);
    onBack();
  }

  if (loading) {
    return (
      <div className="flex items-center justify-center h-64">
        <div className="w-6 h-6 border-2 border-accent border-t-transparent rounded-full animate-spin" />
      </div>
    );
  }

  if (!goal) return null;

  const pct = progress.total > 0 ? Math.round((progress.done / progress.total) * 100) : 0;

  return (
    <div className="max-w-3xl mx-auto px-6 py-6 animate-fade-in">
      {/* Back button */}
      <button
        onClick={onBack}
        className="flex items-center gap-2 text-muted hover:text-text text-sm mb-5 transition-colors"
      >
        <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
          <line x1="19" y1="12" x2="5" y2="12"/><polyline points="12 19 5 12 12 5"/>
        </svg>
        All Goals
      </button>

      {/* Goal header */}
      <div className="rounded-2xl border border-border bg-surface px-6 py-5 mb-6">
        <div className="flex items-start gap-4">
          <span className="text-4xl">{goal.emoji}</span>
          <div className="flex-1 min-w-0">
            <div className="flex items-center gap-2 mb-1">
              <h1 className="text-text font-bold text-xl">{goal.title}</h1>
              <span className={`text-xs px-2 py-0.5 rounded-full font-medium ${
                goal.status === "active" ? "bg-success/10 text-success" :
                goal.status === "completed" ? "bg-accent/10 text-accent" :
                "bg-border text-muted"
              }`}>{goal.status}</span>
            </div>
            {goal.description && <p className="text-muted text-sm mb-3">{goal.description}</p>}

            <div className="flex items-center gap-4 text-xs text-muted mb-3">
              {goal.daily_minutes && <span>⏱ {goal.daily_minutes}m/day</span>}
              {goal.target_days && <span>📆 {goal.target_days} days</span>}
              {goal.start_date && <span>Started {goal.start_date}</span>}
            </div>

            <div className="flex items-center gap-3">
              <div className="flex-1 h-2 bg-border rounded-full overflow-hidden">
                <div className="h-full bg-accent rounded-full transition-all" style={{ width: `${pct}%` }} />
              </div>
              <span className="font-mono text-accent text-sm font-bold">{pct}%</span>
              <span className="text-muted text-xs">{progress.done}/{progress.total} tasks</span>
            </div>
          </div>
          <div className="flex gap-1">
            <button
              onClick={handleArchive}
              className="px-3 py-1.5 rounded-lg text-xs text-muted hover:text-text hover:bg-surface-2 border border-border transition-colors"
            >
              {goal.status === "active" ? "Pause" : "Resume"}
            </button>
            <button
              onClick={handleDelete}
              className="px-3 py-1.5 rounded-lg text-xs text-muted hover:text-danger hover:bg-danger/10 border border-border transition-colors"
            >
              Delete
            </button>
          </div>
        </div>
      </div>

      {/* Plan overview */}
      {plan?.overview && (
        <div className="rounded-xl border border-border bg-surface px-4 py-3 mb-5">
          <p className="text-xs text-muted font-medium uppercase tracking-wide mb-1">AI Plan Overview</p>
          <p className="text-text-dim text-sm leading-relaxed">{plan.overview}</p>
        </div>
      )}

      {/* Phases */}
      {phases.map((phase) => (
        <PhaseSection
          key={phase.id}
          phase={phase}
          tasks={tasksByPhase[phase.id] || []}
          dayKey={dayKey}
          onTaskToggle={handleTaskToggle}
          onTaskDelete={handleTaskDelete}
          onScheduleToday={handleScheduleToday}
        />
      ))}

      {/* Unplanned tasks */}
      {unplannedTasks.length > 0 && (
        <div className="rounded-2xl border border-border bg-surface overflow-hidden mb-4">
          <div className="px-4 py-3 border-b border-border">
            <h3 className="text-text font-semibold text-sm">Tasks</h3>
          </div>
          <div className="divide-y divide-border">
            {unplannedTasks.map((task) => (
              <div key={task.id} className="flex items-center gap-3 px-4 py-3 group hover:bg-surface-2 transition-colors">
                <button
                  onClick={() => handleTaskToggle(task)}
                  className={`w-5 h-5 rounded-md border flex items-center justify-center flex-shrink-0 transition-all ${
                    task.completed ? "bg-success/20 border-success/40" : "border-border-2 hover:border-accent/50"
                  }`}
                >
                  {task.completed && (
                    <svg width="10" height="10" viewBox="0 0 24 24" fill="none" stroke="#10b981" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round">
                      <polyline points="20 6 9 17 4 12"/>
                    </svg>
                  )}
                </button>
                <div className="flex-1 min-w-0">
                  <p className={`text-sm ${task.completed ? "text-muted line-through" : "text-text"}`}>{task.title}</p>
                </div>
                <div className="flex items-center gap-1 opacity-0 group-hover:opacity-100 transition-opacity">
                  <span className="text-muted text-xs mr-1">{task.estimated_minutes}m</span>
                  {!task.completed && (
                    <button
                      onClick={() => handleScheduleToday(task)}
                      className={`px-2 py-1 rounded text-xs font-medium transition-colors ${
                        task.scheduled_date === dayKey ? "bg-accent/20 text-accent" : "text-muted hover:text-accent hover:bg-accent/10"
                      }`}
                    >
                      {task.scheduled_date === dayKey ? "📅 Today" : "+ Today"}
                    </button>
                  )}
                  <button onClick={() => handleTaskDelete(task.id)} className="w-6 h-6 flex items-center justify-center rounded text-muted hover:text-danger transition-colors">
                    <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                      <line x1="18" y1="6" x2="6" y2="18"/><line x1="6" y1="6" x2="18" y2="18"/>
                    </svg>
                  </button>
                </div>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* Add task */}
      <div className="mt-2">
        {addingTask ? (
          <form onSubmit={handleAddTask} className="flex gap-2">
            <input
              autoFocus
              value={newTaskTitle}
              onChange={(e) => setNewTaskTitle(e.target.value)}
              placeholder="Task title..."
              className="flex-1 px-3 py-2 rounded-xl border border-border bg-surface text-text text-sm placeholder:text-muted focus:outline-none focus:border-accent/50"
            />
            <button type="submit" className="px-4 py-2 rounded-xl bg-accent text-bg text-sm font-medium">Add</button>
            <button type="button" onClick={() => setAddingTask(false)} className="px-3 py-2 rounded-xl border border-border text-muted text-sm">Cancel</button>
          </form>
        ) : (
          <button
            onClick={() => setAddingTask(true)}
            className="flex items-center gap-2 text-muted hover:text-text text-sm transition-colors py-2"
          >
            <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
              <line x1="12" y1="5" x2="12" y2="19"/><line x1="5" y1="12" x2="19" y2="12"/>
            </svg>
            Add task
          </button>
        )}
      </div>
    </div>
  );
}
