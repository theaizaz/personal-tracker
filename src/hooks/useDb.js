import Database from "@tauri-apps/plugin-sql";

let _db = null;

async function getDb() {
  if (!_db) _db = await Database.load("sqlite:personal_tracker.db");
  return _db;
}

export async function initDb() {
  const db = await getDb();

  await db.execute(`CREATE TABLE IF NOT EXISTS settings (key TEXT PRIMARY KEY, value TEXT)`);

  await db.execute(`
    CREATE TABLE IF NOT EXISTS goals (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      title TEXT NOT NULL,
      description TEXT,
      emoji TEXT DEFAULT '🎯',
      color TEXT DEFAULT '#f59e0b',
      daily_minutes INTEGER DEFAULT 60,
      target_days INTEGER,
      start_date TEXT,
      end_date TEXT,
      status TEXT DEFAULT 'active',
      created_at TEXT DEFAULT (datetime('now'))
    )
  `);

  await db.execute(`
    CREATE TABLE IF NOT EXISTS plans (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      goal_id INTEGER REFERENCES goals(id) ON DELETE CASCADE,
      overview TEXT,
      total_phases INTEGER DEFAULT 1,
      created_at TEXT DEFAULT (datetime('now'))
    )
  `);

  await db.execute(`
    CREATE TABLE IF NOT EXISTS plan_phases (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      plan_id INTEGER REFERENCES plans(id) ON DELETE CASCADE,
      goal_id INTEGER REFERENCES goals(id) ON DELETE CASCADE,
      phase_number INTEGER,
      title TEXT,
      description TEXT,
      start_date TEXT,
      end_date TEXT
    )
  `);

  await db.execute(`
    CREATE TABLE IF NOT EXISTS tasks (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      goal_id INTEGER REFERENCES goals(id) ON DELETE CASCADE,
      phase_id INTEGER,
      title TEXT NOT NULL,
      description TEXT,
      estimated_minutes INTEGER DEFAULT 30,
      scheduled_date TEXT,
      completed INTEGER DEFAULT 0,
      completed_at TEXT,
      order_index INTEGER DEFAULT 0,
      created_at TEXT DEFAULT (datetime('now'))
    )
  `);

  // Schema migration: drop tasks table if it has old schema (missing 'title' column)
  const taskCols = await db.select("PRAGMA table_info(tasks)");
  if (!taskCols.some((c) => c.name === "title")) {
    await db.execute("DROP TABLE tasks");
    await db.execute(`
      CREATE TABLE tasks (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        goal_id INTEGER REFERENCES goals(id) ON DELETE CASCADE,
        phase_id INTEGER,
        title TEXT NOT NULL,
        description TEXT,
        estimated_minutes INTEGER DEFAULT 30,
        scheduled_date TEXT,
        scheduled_time TEXT,
        completed INTEGER DEFAULT 0,
        completed_at TEXT,
        order_index INTEGER DEFAULT 0,
        created_at TEXT DEFAULT (datetime('now'))
      )
    `);
  } else {
    // Add scheduled_time column if it doesn't exist yet
    if (!taskCols.some((c) => c.name === "scheduled_time")) {
      await db.execute("ALTER TABLE tasks ADD COLUMN scheduled_time TEXT");
    }
  }

  await db.execute(`
    CREATE TABLE IF NOT EXISTS sessions (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      task_id INTEGER,
      goal_id INTEGER REFERENCES goals(id) ON DELETE CASCADE,
      day_key TEXT NOT NULL,
      duration_seconds INTEGER DEFAULT 0,
      started_at TEXT,
      ended_at TEXT
    )
  `);

  await db.execute(`
    CREATE TABLE IF NOT EXISTS chat_messages (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      role TEXT NOT NULL,
      content TEXT NOT NULL,
      goal_id INTEGER,
      created_at TEXT DEFAULT (datetime('now'))
    )
  `);

  await db.execute(`
    CREATE TABLE IF NOT EXISTS app_logs (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      level TEXT NOT NULL,
      context TEXT,
      message TEXT NOT NULL,
      detail TEXT,
      created_at TEXT DEFAULT (datetime('now'))
    )
  `);

  return db;
}

// ── Logging ────────────────────────────────────────────────────
export async function writeLog(level, context, message, detail = null) {
  try {
    const db = await getDb();
    await db.execute(
      "INSERT INTO app_logs (level, context, message, detail) VALUES (?, ?, ?, ?)",
      [level, context, message, detail ? String(detail) : null]
    );
    // Keep only last 500 log entries
    await db.execute("DELETE FROM app_logs WHERE id NOT IN (SELECT id FROM app_logs ORDER BY id DESC LIMIT 500)");
  } catch (_) { /* never throw from logger */ }
}

export async function getLogs(limit = 100) {
  const db = await getDb();
  return db.select("SELECT * FROM app_logs ORDER BY id DESC LIMIT ?", [limit]);
}

// ── Settings ──────────────────────────────────────────────────
export async function getSetting(key, defaultValue = null) {
  const db = await getDb();
  const rows = await db.select("SELECT value FROM settings WHERE key = ?", [key]);
  return rows.length === 0 ? defaultValue : rows[0].value;
}

export async function setSetting(key, value) {
  const db = await getDb();
  await db.execute(
    "INSERT INTO settings (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value",
    [key, String(value)]
  );
}

// ── Goals ──────────────────────────────────────────────────────
export async function getGoals() {
  const db = await getDb();
  return db.select("SELECT * FROM goals ORDER BY created_at DESC");
}

export async function getGoal(id) {
  const db = await getDb();
  const rows = await db.select("SELECT * FROM goals WHERE id = ?", [id]);
  return rows[0] || null;
}

export async function createGoal({ title, description, emoji, color, daily_minutes, target_days, start_date, end_date }) {
  const db = await getDb();
  const result = await db.execute(
    `INSERT INTO goals (title, description, emoji, color, daily_minutes, target_days, start_date, end_date)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
    [title, description || null, emoji || "🎯", color || "#f59e0b",
     daily_minutes || 60, target_days || null, start_date || null, end_date || null]
  );
  return result.lastInsertId;
}

export async function updateGoalStatus(id, status) {
  const db = await getDb();
  await db.execute("UPDATE goals SET status = ? WHERE id = ?", [status, id]);
}

export async function deleteGoal(id) {
  const db = await getDb();
  await db.execute("DELETE FROM goals WHERE id = ?", [id]);
}

// ── Plans ──────────────────────────────────────────────────────
export async function createPlan(goal_id, overview, total_phases) {
  const db = await getDb();
  const result = await db.execute(
    "INSERT INTO plans (goal_id, overview, total_phases) VALUES (?, ?, ?)",
    [goal_id, overview || null, total_phases || 1]
  );
  return result.lastInsertId;
}

export async function getPlanForGoal(goal_id) {
  const db = await getDb();
  const rows = await db.select("SELECT * FROM plans WHERE goal_id = ? ORDER BY id DESC LIMIT 1", [goal_id]);
  return rows[0] || null;
}

// ── Phases ─────────────────────────────────────────────────────
export async function createPhase(plan_id, goal_id, phase_number, title, description, start_date, end_date) {
  const db = await getDb();
  const result = await db.execute(
    `INSERT INTO plan_phases (plan_id, goal_id, phase_number, title, description, start_date, end_date)
     VALUES (?, ?, ?, ?, ?, ?, ?)`,
    [plan_id, goal_id, phase_number, title, description || null, start_date || null, end_date || null]
  );
  return result.lastInsertId;
}

export async function getPhasesForPlan(plan_id) {
  const db = await getDb();
  return db.select("SELECT * FROM plan_phases WHERE plan_id = ? ORDER BY phase_number", [plan_id]);
}

// ── Tasks ──────────────────────────────────────────────────────
export async function createTask({ goal_id, phase_id, title, description, estimated_minutes, scheduled_date, order_index }) {
  const db = await getDb();
  const result = await db.execute(
    `INSERT INTO tasks (goal_id, phase_id, title, description, estimated_minutes, scheduled_date, order_index)
     VALUES (?, ?, ?, ?, ?, ?, ?)`,
    [goal_id, phase_id || null, title, description || null,
     estimated_minutes || 30, scheduled_date || null, order_index || 0]
  );
  return result.lastInsertId;
}

export async function getTasksForGoal(goal_id) {
  const db = await getDb();
  return db.select(
    "SELECT * FROM tasks WHERE goal_id = ? ORDER BY phase_id, order_index, id",
    [goal_id]
  );
}

export async function getTasksForPhase(phase_id) {
  const db = await getDb();
  return db.select("SELECT * FROM tasks WHERE phase_id = ? ORDER BY order_index, id", [phase_id]);
}

export async function getTodayTasks(day_key) {
  const db = await getDb();
  return db.select(
    `SELECT t.*, g.title as goal_title, g.color as goal_color, g.emoji as goal_emoji
     FROM tasks t
     LEFT JOIN goals g ON t.goal_id = g.id
     WHERE t.scheduled_date = ? AND (g.status = 'active' OR g.status IS NULL)
     ORDER BY t.phase_id, t.order_index, t.id`,
    [day_key]
  );
}

export async function completeTask(id) {
  const db = await getDb();
  await db.execute(
    "UPDATE tasks SET completed = 1, completed_at = datetime('now') WHERE id = ?",
    [id]
  );
}

export async function uncompleteTask(id) {
  const db = await getDb();
  await db.execute("UPDATE tasks SET completed = 0, completed_at = NULL WHERE id = ?", [id]);
}

export async function deleteTask(id) {
  const db = await getDb();
  await db.execute("DELETE FROM tasks WHERE id = ?", [id]);
}

export async function updateTaskSchedule(id, scheduled_date) {
  const db = await getDb();
  await db.execute("UPDATE tasks SET scheduled_date = ? WHERE id = ?", [scheduled_date, id]);
}

export async function getGoalProgress(goal_id) {
  const db = await getDb();
  const rows = await db.select(
    "SELECT COUNT(*) as total, SUM(completed) as done FROM tasks WHERE goal_id = ?",
    [goal_id]
  );
  return rows[0] || { total: 0, done: 0 };
}

// ── Sessions ───────────────────────────────────────────────────
export async function createSession(task_id, goal_id, day_key) {
  const db = await getDb();
  const result = await db.execute(
    `INSERT INTO sessions (task_id, goal_id, day_key, duration_seconds, started_at)
     VALUES (?, ?, ?, 0, datetime('now'))`,
    [task_id, goal_id, day_key]
  );
  return result.lastInsertId;
}

export async function endSession(id, duration_seconds) {
  const db = await getDb();
  await db.execute(
    "UPDATE sessions SET duration_seconds = ?, ended_at = datetime('now') WHERE id = ?",
    [duration_seconds, id]
  );
}

export async function updateSessionDuration(id, duration_seconds) {
  const db = await getDb();
  await db.execute("UPDATE sessions SET duration_seconds = ? WHERE id = ?", [duration_seconds, id]);
}

export async function getTodaySessions(day_key) {
  const db = await getDb();
  return db.select(
    `SELECT s.*, t.title as task_title, g.title as goal_title, g.emoji as goal_emoji
     FROM sessions s
     LEFT JOIN tasks t ON s.task_id = t.id
     LEFT JOIN goals g ON s.goal_id = g.id
     WHERE s.day_key = ?
     ORDER BY s.id DESC`,
    [day_key]
  );
}

export async function getGoalTimeByDay(goal_id, days = 90) {
  const db = await getDb();
  return db.select(
    `SELECT day_key, SUM(duration_seconds) as total_seconds
     FROM sessions
     WHERE goal_id = ? AND day_key >= date('now', '-' || ? || ' days')
     GROUP BY day_key ORDER BY day_key`,
    [goal_id, days]
  );
}

export async function getTotalTimePerGoal(days = 7) {
  const db = await getDb();
  return db.select(
    `SELECT g.id, g.title, g.emoji, g.color, g.daily_minutes,
            COALESCE(SUM(s.duration_seconds), 0) as total_seconds,
            COUNT(DISTINCT s.day_key) as active_days
     FROM goals g
     LEFT JOIN sessions s ON g.id = s.goal_id
       AND s.day_key >= date('now', '-' || ? || ' days')
     WHERE g.status = 'active'
     GROUP BY g.id ORDER BY g.created_at DESC`,
    [days]
  );
}

export async function getHeatmapData(goal_id, days = 90) {
  const db = await getDb();
  return db.select(
    `SELECT day_key, SUM(duration_seconds) as seconds
     FROM sessions WHERE goal_id = ?
     AND day_key >= date('now', '-' || ? || ' days')
     GROUP BY day_key`,
    [goal_id, days]
  );
}

export async function getStreakForGoal(goal_id) {
  const db = await getDb();
  const rows = await db.select(
    "SELECT DISTINCT day_key FROM sessions WHERE goal_id = ? ORDER BY day_key DESC",
    [goal_id]
  );
  if (rows.length === 0) return { current: 0, longest: 0 };

  const dates = rows.map((r) => r.day_key);
  const today = new Date().toISOString().slice(0, 10);
  const yesterday = new Date(Date.now() - 86400000).toISOString().slice(0, 10);

  let current = 0;
  if (dates[0] === today || dates[0] === yesterday) {
    let checkDate = dates[0];
    for (const d of dates) {
      if (d === checkDate) {
        current++;
        checkDate = new Date(new Date(checkDate).getTime() - 86400000).toISOString().slice(0, 10);
      } else break;
    }
  }

  let longest = 1;
  let streak = 1;
  for (let i = 0; i < dates.length - 1; i++) {
    const diff = (new Date(dates[i]) - new Date(dates[i + 1])) / 86400000;
    if (diff === 1) {
      streak++;
      longest = Math.max(longest, streak);
    } else {
      streak = 1;
    }
  }
  longest = Math.max(longest, current);

  return { current, longest };
}

export async function getWeeklyStats() {
  const db = await getDb();
  return db.select(
    `SELECT g.id, g.title, g.emoji, g.color, g.daily_minutes,
            COALESCE(SUM(s.duration_seconds), 0) as week_seconds,
            COUNT(DISTINCT s.day_key) as active_days,
            COUNT(DISTINCT CASE WHEN t.completed = 1 AND t.completed_at >= date('now', '-7 days') THEN t.id END) as tasks_done
     FROM goals g
     LEFT JOIN sessions s ON g.id = s.goal_id AND s.day_key >= date('now', '-7 days')
     LEFT JOIN tasks t ON g.id = t.goal_id
     WHERE g.status = 'active'
     GROUP BY g.id`,
    []
  );
}

// ── Chat ───────────────────────────────────────────────────────
export async function saveChatMessage(role, content, goal_id = null) {
  const db = await getDb();
  const result = await db.execute(
    "INSERT INTO chat_messages (role, content, goal_id) VALUES (?, ?, ?)",
    [role, content, goal_id]
  );
  return result.lastInsertId;
}

export async function getChatMessages(limit = 100) {
  const db = await getDb();
  const rows = await db.select(
    "SELECT * FROM chat_messages ORDER BY id DESC LIMIT ?",
    [limit]
  );
  return rows.reverse();
}

export async function clearChatHistory() {
  const db = await getDb();
  await db.execute("DELETE FROM chat_messages");
}

// ── Scheduling ─────────────────────────────────────────────────
export async function getUpcomingTasks(dayKey, days = 7) {
  const db = await getDb();
  return db.select(
    `SELECT t.*, g.title as goal_title, g.color as goal_color, g.emoji as goal_emoji
     FROM tasks t
     LEFT JOIN goals g ON t.goal_id = g.id
     WHERE t.scheduled_date > ? AND t.scheduled_date <= date(?, '+' || ? || ' days')
       AND t.completed = 0 AND (g.status = 'active' OR g.status IS NULL)
     ORDER BY t.scheduled_date,
              CASE WHEN t.scheduled_time IS NULL THEN '99:99' ELSE t.scheduled_time END,
              t.order_index`,
    [dayKey, dayKey, days]
  );
}

export async function updateTaskTime(id, scheduled_time) {
  const db = await getDb();
  await db.execute("UPDATE tasks SET scheduled_time = ? WHERE id = ?", [scheduled_time || null, id]);
}

export async function autoScheduleDay(date, dayStartHour) {
  const db = await getDb();
  const tasks = await db.select(
    `SELECT t.* FROM tasks t
     LEFT JOIN goals g ON t.goal_id = g.id
     WHERE t.scheduled_date = ? AND t.completed = 0
       AND (g.status = 'active' OR g.status IS NULL)
     ORDER BY CASE WHEN t.scheduled_time IS NULL THEN '99:99' ELSE t.scheduled_time END,
              t.order_index, t.id`,
    [date]
  );

  // Start at dayStartHour, or after the last already-scheduled task
  let currentMinutes = (dayStartHour || 6) * 60;
  const alreadyScheduled = tasks.filter((t) => t.scheduled_time);
  if (alreadyScheduled.length > 0) {
    const last = alreadyScheduled[alreadyScheduled.length - 1];
    const [h, m] = last.scheduled_time.split(":").map(Number);
    currentMinutes = Math.max(currentMinutes, h * 60 + m + (last.estimated_minutes || 30));
  }

  for (const task of tasks.filter((t) => !t.scheduled_time)) {
    const h = Math.floor(currentMinutes / 60) % 24;
    const m = currentMinutes % 60;
    await db.execute("UPDATE tasks SET scheduled_time = ? WHERE id = ?", [
      `${String(h).padStart(2, "0")}:${String(m).padStart(2, "0")}`,
      task.id,
    ]);
    currentMinutes += task.estimated_minutes || 30;
  }
}

export async function deleteGoalsWithoutTasks() {
  const db = await getDb();
  await db.execute(
    "DELETE FROM goals WHERE id NOT IN (SELECT DISTINCT goal_id FROM tasks WHERE goal_id IS NOT NULL)"
  );
}
