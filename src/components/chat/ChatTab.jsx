import { useState, useEffect, useRef, useCallback } from "react";
import {
  getChatMessages, saveChatMessage, clearChatHistory,
  getWeeklyStats, createGoal, createPlan, createPhase, createTask, autoScheduleDay
} from "../../hooks/useDb.js";
import { callAI } from "../../utils/aiService.js";

const SYSTEM_PROMPT = `You are a productivity assistant. Ask 2 short questions before creating any plan: (1) how many minutes per day, (2) experience level. After getting answers, output the plan wrapped in <plan>...</plan> tags with this exact JSON structure: {"goal": {"title": "", "description": "", "emoji": "relevant emoji", "color": "#hex", "daily_minutes": 60, "target_days": 30}, "overview": "", "phases": [{"phase_number": 1, "title": "", "description": "", "tasks": [{"title": "", "description": "detailed action notes", "estimated_minutes": 30, "day": 1}]}]}. Each task must have a day number (1 = today). Keep descriptions detailed and actionable. For general questions, answer concisely using markdown.`;

async function buildContext() {
  try {
    const stats = await getWeeklyStats();
    if (stats.length === 0) return "";
    return stats.map((s) =>
      `Goal: ${s.emoji} ${s.title} | This week: ${Math.round((s.week_seconds || 0) / 60)}m | Days: ${s.active_days}/7 | Tasks done: ${s.tasks_done}`
    ).join("\n");
  } catch {
    return "";
  }
}

function extractPlan(text) {
  // Primary: <plan>...</plan> tags
  const planMatch = text.match(/<plan>([\s\S]*?)<\/plan>/);
  if (planMatch) {
    try {
      const data = JSON.parse(planMatch[1].trim());
      if (data.goal && data.phases) return data;
    } catch {}
  }
  return null;
}

// Try to parse a plan from model output — handles <plan> JSON, ```json blocks, and markdown Day/Phase headers
function parseMarkdownPlan(text) {
  // 1. Try JSON/XML code block
  const jsonMatch = text.match(/```(?:json|xml)?\s*([\s\S]*?)```/);
  if (jsonMatch) {
    try {
      const data = JSON.parse(jsonMatch[1].trim());
      if (data.goal && data.phases) return data;
      if (data.tasks && Array.isArray(data.tasks)) {
        return {
          goal: {
            title: data.title || "New Goal",
            description: data.description || "",
            emoji: "🎯",
            color: "#f59e0b",
            daily_minutes: 60,
            target_days: Math.max(data.tasks.length, 7),
          },
          overview: data.description || "",
          phases: [{
            phase_number: data.phase_number || 1,
            title: data.title || "Phase 1",
            description: data.description || "",
            tasks: data.tasks.map((t, i) => ({
              title: t.title,
              description: t.description || "",
              estimated_minutes: t.estimated_minutes || 30,
              day: t.day || (i + 1),
            })),
          }],
        };
      }
    } catch {}
  }

  // 2. Parse markdown with "**Day X-Y:** Title" or "Phase N: Title" headers and bullet tasks
  const lines = text.split("\n");
  const phases = [];
  let currentPhase = null;
  let goalTitle = "";
  let phaseNum = 0;

  for (const line of lines) {
    const trimmed = line.trim();
    if (!trimmed) continue;

    if (!goalTitle && /^#{1,2}\s/.test(trimmed)) {
      goalTitle = trimmed.replace(/^#+\s*/, "").replace(/\*\*/g, "").trim();
      continue;
    }

    // Pick up a standalone bold line as goal title (e.g. "**30-Day Fitness Plan**")
    if (!goalTitle) {
      const boldOnly = trimmed.match(/^\*\*([^*]+)\*\*[:\s]*$/);
      if (boldOnly && !/^(day|phase|week|step)\s/i.test(boldOnly[1])) {
        goalTitle = boldOnly[1].trim();
        continue;
      }
    }

    // Match "**Day 1-3: Title**", "Day 1:", "**Phase 1: Title**", "## Day 1"
    const phaseMatch = trimmed.match(/^(?:#{1,4}\s*)?(?:\*\*)?(?:Day\s+(\d+)(?:\s*[-–]\s*(\d+))?|Phase\s+(\d+))[:\s–-]+([^*\n]*)(?:\*\*)?$/i);
    if (phaseMatch) {
      phaseNum++;
      const startDay = parseInt(phaseMatch[1] || phaseMatch[3]) || phaseNum;
      const endDay = parseInt(phaseMatch[2]) || startDay;
      const title = (phaseMatch[4] || "").replace(/\*\*/g, "").trim();
      currentPhase = {
        phase_number: phaseNum,
        title: title || `Day ${startDay}`,
        description: "",
        tasks: [],
        _startDay: startDay,
        _endDay: endDay,
      };
      phases.push(currentPhase);
      continue;
    }

    // Bullet or numbered list item → task under current phase
    if (currentPhase && (trimmed.startsWith("- ") || trimmed.startsWith("* ") || /^\d+\.\s/.test(trimmed))) {
      const taskText = trimmed.replace(/^[-*]\s+/, "").replace(/^\d+\.\s+/, "").replace(/\*\*/g, "").trim();
      if (taskText.length > 2) {
        const taskIdx = currentPhase.tasks.length;
        const assignedDay = Math.min(currentPhase._startDay + taskIdx, currentPhase._endDay);
        currentPhase.tasks.push({
          title: taskText,
          description: "",
          estimated_minutes: 30,
          day: assignedDay,
        });
      }
    }
  }

  if (phases.length === 0) return null;

  const maxDay = Math.max(...phases.map((p) => p._endDay || p._startDay || 1));

  return {
    goal: { title: goalTitle || "New Goal", description: "", emoji: "🎯", color: "#f59e0b", daily_minutes: 60, target_days: maxDay + 7 },
    overview: "",
    phases,
  };
}

async function insertPlanToDb(planData, dayKey, dayStartHour = 6) {
  const { goal: gData, overview, phases } = planData;
  const startMs = Date.now();
  const start = new Date(startMs).toISOString().slice(0, 10);
  const endDate = gData.target_days
    ? new Date(startMs + gData.target_days * 86400000).toISOString().slice(0, 10)
    : null;

  const goalId = await createGoal({
    title: gData.title,
    description: gData.description,
    emoji: gData.emoji || "🎯",
    color: gData.color || "#f59e0b",
    daily_minutes: gData.daily_minutes || 60,
    target_days: gData.target_days || null,
    start_date: start,
    end_date: endDate,
  });

  const planId = await createPlan(goalId, overview || "", phases.length);

  const affectedDates = new Set();
  let taskOrderGlobal = 0;
  for (const phase of phases) {
    const phaseId = await createPhase(
      planId, goalId, phase.phase_number,
      phase.title, phase.description || "",
      null, null
    );
    for (const t of phase.tasks) {
      let scheduleDate = null;
      if (t.day != null && t.day >= 1) {
        scheduleDate = t.day === 1
          ? dayKey
          : new Date(startMs + (t.day - 1) * 86400000).toISOString().slice(0, 10);
        affectedDates.add(scheduleDate);
      }
      await createTask({
        goal_id: goalId,
        phase_id: phaseId,
        title: t.title,
        description: t.description || null,
        estimated_minutes: t.estimated_minutes || 30,
        scheduled_date: scheduleDate,
        order_index: taskOrderGlobal++,
      });
    }
  }

  // Auto-assign times to all affected dates
  for (const date of affectedDates) {
    await autoScheduleDay(date, dayStartHour);
  }

  return goalId;
}

// Simple markdown renderer
function MarkdownText({ text }) {
  const lines = text.split("\n");
  const elements = [];
  let i = 0;

  while (i < lines.length) {
    const line = lines[i];
    const trimmed = line.trim();

    if (!trimmed) {
      elements.push(<div key={i} className="h-2" />);
      i++;
      continue;
    }

    if (trimmed.startsWith("### ")) {
      elements.push(<p key={i} className="font-semibold text-text mt-2 mb-1">{renderInline(trimmed.slice(4))}</p>);
    } else if (trimmed.startsWith("## ")) {
      elements.push(<p key={i} className="font-bold text-text text-base mt-3 mb-1">{renderInline(trimmed.slice(3))}</p>);
    } else if (trimmed.startsWith("# ")) {
      elements.push(<p key={i} className="font-bold text-text text-lg mt-3 mb-1">{renderInline(trimmed.slice(2))}</p>);
    } else if (trimmed.startsWith("- ") || trimmed.startsWith("* ")) {
      elements.push(
        <div key={i} className="flex gap-2 ml-2">
          <span className="text-accent mt-1 flex-shrink-0">•</span>
          <span>{renderInline(trimmed.slice(2))}</span>
        </div>
      );
    } else if (/^\d+\.\s/.test(trimmed)) {
      const num = trimmed.match(/^(\d+)\./)[1];
      elements.push(
        <div key={i} className="flex gap-2 ml-2">
          <span className="text-accent flex-shrink-0 font-mono text-xs mt-0.5">{num}.</span>
          <span>{renderInline(trimmed.replace(/^\d+\.\s/, ""))}</span>
        </div>
      );
    } else {
      elements.push(<p key={i} className="leading-relaxed">{renderInline(trimmed)}</p>);
    }
    i++;
  }

  return <div className="flex flex-col gap-0.5 text-sm">{elements}</div>;
}

function renderInline(text) {
  const parts = [];
  const regex = /(\*\*([^*]+)\*\*|\*([^*]+)\*|`([^`]+)`)/g;
  let last = 0;
  let match;
  let key = 0;

  while ((match = regex.exec(text)) !== null) {
    if (match.index > last) parts.push(text.slice(last, match.index));
    if (match[2]) parts.push(<strong key={key++} className="font-semibold text-text">{match[2]}</strong>);
    else if (match[3]) parts.push(<em key={key++} className="italic">{match[3]}</em>);
    else if (match[4]) parts.push(<code key={key++} className="font-mono text-xs bg-surface px-1 py-0.5 rounded text-accent">{match[4]}</code>);
    last = match.index + match[0].length;
  }

  if (last < text.length) parts.push(text.slice(last));
  return parts.length > 0 ? parts : text;
}

function CopyButton({ text }) {
  const [copied, setCopied] = useState(false);

  function handleCopy() {
    navigator.clipboard.writeText(text).then(() => {
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    });
  }

  return (
    <button
      onClick={handleCopy}
      className="opacity-0 group-hover:opacity-100 transition-opacity p-1 rounded-md hover:bg-surface text-muted hover:text-text"
      title="Copy"
    >
      {copied ? (
        <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round">
          <polyline points="20 6 9 17 4 12"/>
        </svg>
      ) : (
        <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
          <rect x="9" y="9" width="13" height="13" rx="2" ry="2"/><path d="M5 15H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v1"/>
        </svg>
      )}
    </button>
  );
}

function MessageBubble({ msg, onSavePlan, dayKey }) {
  const isUser = msg.role === "user";
  const displayText = msg.content.replace(/<plan>[\s\S]*?<\/plan>/g, "").trim();
  const hasPlanBlock = /<plan>[\s\S]*?<\/plan>/.test(msg.content);

  // Show "Save as Goal" button for assistant messages that look like plans
  const looksLikePlan = !isUser && !hasPlanBlock && (
    /\bday\s*\d/i.test(displayText) ||
    /\bphase\s+\d/i.test(displayText) ||
    /\b(week|step)\s+\d/i.test(displayText) ||
    (displayText.includes("```") && /task|step|day/i.test(displayText))
  );

  return (
    <div className={`flex gap-3 ${isUser ? "flex-row-reverse" : ""} group`}>
      <div className={`w-7 h-7 rounded-full flex items-center justify-center flex-shrink-0 text-xs font-semibold ${
        isUser ? "bg-accent/20 text-accent" : "bg-surface-2 text-text-dim"
      }`}>
        {isUser ? "You" : "AI"}
      </div>
      <div className="flex flex-col gap-1 max-w-[80%]">
        <div className={`rounded-2xl px-4 py-3 text-sm leading-relaxed ${
          isUser
            ? "bg-accent/15 text-text rounded-tr-sm"
            : "bg-surface-2 border border-border text-text rounded-tl-sm"
        }`}>
          {isUser
            ? <p className="whitespace-pre-wrap">{displayText}</p>
            : <MarkdownText text={displayText || "..."} />
          }
        </div>
        {!isUser && (
          <div className="flex items-center gap-1 px-1">
            <CopyButton text={displayText} />
            {looksLikePlan && (
              <button
                onClick={() => onSavePlan(displayText)}
                className="flex items-center gap-1 px-2 py-1 rounded-md bg-accent/10 hover:bg-accent/20 text-accent text-[11px] font-medium"
              >
                <svg width="11" height="11" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round">
                  <path d="M19 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h11l5 5v11a2 2 0 0 1-2 2z"/><polyline points="17 21 17 13 7 13 7 21"/><polyline points="7 3 7 8 15 8"/>
                </svg>
                Save as Goal
              </button>
            )}
          </div>
        )}
      </div>
    </div>
  );
}

const STARTERS = [
  "I want to learn about MPU6500 with ESP32",
  "Help me plan a 30-day fitness routine",
  "I want to learn Python for data science",
  "Create a study plan for a job interview",
];

export default function ChatTab({ aiConfig, dayKey, dayStartHour = 6, addToast, onGoalCreated }) {
  const [messages, setMessages] = useState([]);
  const [input, setInput] = useState("");
  const [loading, setLoading] = useState(false);
  const [initialLoad, setInitialLoad] = useState(true);
  const bottomRef = useRef(null);
  const inputRef = useRef(null);

  useEffect(() => {
    getChatMessages(80).then((msgs) => {
      setMessages(msgs.map((m) => ({ role: m.role, content: m.content })));
      setInitialLoad(false);
    });
  }, []);

  useEffect(() => {
    bottomRef.current?.scrollIntoView({ behavior: "smooth" });
  }, [messages, loading]);

  const handleSavePlan = useCallback(async (text) => {
    const parsed = parseMarkdownPlan(text);
    if (!parsed || parsed.phases.length === 0) {
      addToast("Could not extract a plan from this response", "error");
      return;
    }
    try {
      const goalId = await insertPlanToDb(parsed, dayKey, dayStartHour);
      onGoalCreated(goalId);
      addToast(`Goal "${parsed.goal.title}" saved! Going to Goals.`);
    } catch (e) {
      addToast("Failed to save plan: " + e.message, "error");
    }
  }, [dayKey, addToast, onGoalCreated]);

  async function send(text) {
    const content = (text || input).trim();
    if (!content || loading) return;

    const { provider, claudeKey, geminiKey } = aiConfig;
    if (provider === "gemini" && !geminiKey) {
      addToast("Add your Gemini API key in Settings first", "error");
      return;
    }
    if (provider === "claude" && !claudeKey) {
      addToast("Add your Claude API key in Settings first", "error");
      return;
    }

    const userMsg = { role: "user", content };
    await saveChatMessage("user", content);
    const updated = [...messages, userMsg];
    setMessages(updated);
    setInput("");
    setLoading(true);

    try {
      const context = await buildContext();
      const systemWithContext = context
        ? `${SYSTEM_PROMPT}\n\nUSER CONTEXT (current goals):\n${context}`
        : SYSTEM_PROMPT;
      const history = updated.slice(-20).map((m) => ({ role: m.role, content: m.content }));
      const reply = await callAI({ ...aiConfig, systemPrompt: systemWithContext, messages: history });

      const assistantMsg = { role: "assistant", content: reply };
      await saveChatMessage("assistant", reply);
      setMessages([...updated, assistantMsg]);

      const plan = extractPlan(reply);
      if (plan) {
        const goalId = await insertPlanToDb(plan, dayKey, dayStartHour);
        onGoalCreated(goalId);
        addToast(`Goal "${plan.goal.title}" created! Navigating to Goals.`);
      }
    } catch (e) {
      addToast("Error: " + e.message, "error");
    } finally {
      setLoading(false);
      inputRef.current?.focus();
    }
  }

  function handleKey(e) {
    if (e.key === "Enter" && !e.shiftKey) {
      e.preventDefault();
      send();
    }
  }

  async function handleClear() {
    if (!confirm("Clear all chat history?")) return;
    await clearChatHistory();
    setMessages([]);
  }

  const providerLabel = aiConfig?.provider === "gemini"
    ? "Gemini 2.0 Flash"
    : aiConfig?.provider === "ollama"
    ? `Ollama · ${aiConfig?.ollamaModel || "llama3.2"}`
    : "Claude Haiku";

  return (
    <div className="flex flex-col h-screen animate-fade-in">
      <div className="flex items-center justify-between px-6 py-4 border-b border-border flex-shrink-0">
        <div>
          <h1 className="text-text font-semibold text-lg leading-none">AI Assistant</h1>
          <p className="text-muted text-xs mt-0.5">
            {providerLabel} · Create plans, get insights
          </p>
        </div>
        {messages.length > 0 && (
          <button
            onClick={handleClear}
            className="text-xs text-muted hover:text-danger transition-colors px-2 py-1 rounded-lg hover:bg-danger/10"
          >
            Clear
          </button>
        )}
      </div>

      <div className="flex-1 overflow-y-auto px-6 py-5">
        {initialLoad ? (
          <div className="flex items-center justify-center h-32">
            <div className="w-5 h-5 border-2 border-accent border-t-transparent rounded-full animate-spin" />
          </div>
        ) : messages.length === 0 ? (
          <div className="flex flex-col items-center py-12 gap-6">
            <div className="w-16 h-16 rounded-2xl bg-accent/10 border border-accent/20 flex items-center justify-center">
              <svg width="28" height="28" viewBox="0 0 24 24" fill="none" stroke="#f59e0b" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round">
                <path d="M21 15a2 2 0 0 1-2 2H7l-4 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2z"/>
              </svg>
            </div>
            <div className="text-center">
              <p className="text-text font-semibold mb-1">Start a conversation</p>
              <p className="text-muted text-sm">Tell me what you want to learn or accomplish.</p>
            </div>
            {aiConfig?.provider === "ollama" ? null : (!aiConfig?.geminiKey && !aiConfig?.claudeKey && (
              <div className="bg-surface border border-border rounded-xl px-4 py-3 text-center max-w-sm">
                <p className="text-muted text-sm">Add a <strong className="text-text-dim">Gemini</strong> or <strong className="text-text-dim">Claude</strong> API key in Settings to enable AI.</p>
              </div>
            ))}
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 w-full max-w-lg">
              {STARTERS.map((s) => (
                <button
                  key={s}
                  onClick={() => send(s)}
                  className="text-left px-4 py-3 rounded-xl border border-border bg-surface hover:border-border-2 hover:bg-surface-2 text-text-dim text-sm transition-all"
                >
                  {s}
                </button>
              ))}
            </div>
          </div>
        ) : (
          <div className="flex flex-col gap-4 max-w-3xl mx-auto">
            {messages.map((msg, i) => (
              <MessageBubble key={i} msg={msg} onSavePlan={handleSavePlan} dayKey={dayKey} />
            ))}
            {loading && (
              <div className="flex gap-3">
                <div className="w-7 h-7 rounded-full bg-surface-2 flex items-center justify-center text-xs text-text-dim flex-shrink-0">AI</div>
                <div className="bg-surface-2 border border-border rounded-2xl rounded-tl-sm px-4 py-3">
                  <div className="flex gap-1">
                    {[0, 1, 2].map((i) => (
                      <span key={i} className="w-1.5 h-1.5 rounded-full bg-muted animate-bounce" style={{ animationDelay: `${i * 0.15}s` }} />
                    ))}
                  </div>
                </div>
              </div>
            )}
            <div ref={bottomRef} />
          </div>
        )}
      </div>

      <div className="flex-shrink-0 border-t border-border px-6 py-4">
        <div className="flex gap-3 max-w-3xl mx-auto">
          <textarea
            ref={inputRef}
            value={input}
            onChange={(e) => setInput(e.target.value)}
            onKeyDown={handleKey}
            placeholder="Ask anything or describe a goal to create a plan..."
            rows={1}
            className="flex-1 px-4 py-3 rounded-xl border border-border bg-surface text-text text-sm placeholder:text-muted focus:outline-none focus:border-accent/40 resize-none leading-relaxed"
            style={{ minHeight: "44px", maxHeight: "120px" }}
            onInput={(e) => {
              e.target.style.height = "auto";
              e.target.style.height = Math.min(e.target.scrollHeight, 120) + "px";
            }}
          />
          <button
            onClick={() => send()}
            disabled={!input.trim() || loading}
            className="px-4 py-3 rounded-xl bg-accent text-bg font-medium text-sm disabled:opacity-40 disabled:cursor-not-allowed hover:bg-accent-hover transition-colors flex-shrink-0"
          >
            <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
              <line x1="22" y1="2" x2="11" y2="13"/><polygon points="22 2 15 22 11 13 2 9 22 2"/>
            </svg>
          </button>
        </div>
        <p className="text-muted text-[10px] mt-2 text-center max-w-3xl mx-auto">
          Enter to send · Shift+Enter for new line · Hover a response to copy
        </p>
      </div>
    </div>
  );
}
