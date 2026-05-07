import { writeLog } from "../hooks/useDb.js";

// v1beta supports system_instruction for 2.0 models
// 1.5 models are deprecated/not available on v1beta as of 2026
const GEMINI_MODELS = [
  { model: "gemini-2.0-flash",      api: "v1beta" },
  { model: "gemini-2.0-flash-lite", api: "v1beta" },
];

async function sleep(ms) {
  return new Promise((r) => setTimeout(r, ms));
}

async function callClaude(apiKey, systemPrompt, messages, maxTokens) {
  await writeLog("info", "claude", `Sending ${messages.length} messages`);
  const res = await fetch("https://api.anthropic.com/v1/messages", {
    method: "POST",
    headers: {
      "x-api-key": apiKey,
      "anthropic-version": "2023-06-01",
      "content-type": "application/json",
      "anthropic-dangerous-direct-browser-access": "true",
    },
    body: JSON.stringify({
      model: "claude-haiku-4-5-20251001",
      max_tokens: maxTokens,
      system: systemPrompt,
      messages,
    }),
  });

  if (!res.ok) {
    const err = await res.json().catch(() => ({}));
    const msg = err.error?.message || `Claude API error ${res.status}`;
    await writeLog("error", "claude", msg, JSON.stringify(err));
    throw new Error(msg);
  }

  const data = await res.json();
  const text = data.content[0]?.text || "";
  await writeLog("info", "claude", `Response OK (${text.length} chars)`);
  return text;
}

async function callGeminiModel(apiKey, model, apiVersion, systemPrompt, messages, maxTokens) {
  const contents = messages.map((m) => ({
    role: m.role === "assistant" ? "model" : "user",
    parts: [{ text: m.content }],
  }));

  // v1beta uses snake_case field names; v1 uses camelCase
  const sysField = apiVersion === "v1beta" ? "system_instruction" : "systemInstruction";

  const res = await fetch(
    `https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent?key=${apiKey}`.replace("v1beta", apiVersion),
    {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        [sysField]: { parts: [{ text: systemPrompt }] },
        contents,
        generationConfig: { maxOutputTokens: maxTokens },
      }),
    }
  );

  if (!res.ok) {
    const err = await res.json().catch(() => ({}));
    const msg = err.error?.message || `Gemini API error ${res.status}`;
    const isQuota = res.status === 429 || msg.toLowerCase().includes("quota") || msg.toLowerCase().includes("rate");
    const isNotFound = res.status === 404 || msg.toLowerCase().includes("not found");
    await writeLog(isQuota ? "warn" : "error", `gemini:${model}`, msg, JSON.stringify(err));
    const error = new Error(msg);
    error.isQuota = isQuota || isNotFound;
    error.retryDelay = err.error?.details?.find(d => d.retryDelay)?.retryDelay;
    throw error;
  }

  const data = await res.json();
  const text = data.candidates?.[0]?.content?.parts?.[0]?.text || "";
  await writeLog("info", `gemini`, `${model} OK (${text.length} chars)`);
  return text;
}

async function callGemini(apiKey, systemPrompt, messages, maxTokens) {
  for (let i = 0; i < GEMINI_MODELS.length; i++) {
    const { model, api } = GEMINI_MODELS[i];
    try {
      await writeLog("info", "gemini", `Trying model: ${model} (${api})`);
      return await callGeminiModel(apiKey, model, api, systemPrompt, messages, maxTokens);
    } catch (err) {
      if (err.isQuota && i < GEMINI_MODELS.length - 1) {
        await writeLog("warn", "gemini", `Falling back from ${model} → ${GEMINI_MODELS[i + 1].model}`);
        await sleep(800);
        continue;
      }
      if (err.isQuota) {
        // limit: 0 means daily free-tier quota is gone — resets at midnight Google time
        const isDailyLimit = err.message?.includes("limit: 0");
        await writeLog("warn", "gemini", `All models daily quota exhausted`);
        if (isDailyLimit) {
          throw new Error("Gemini free-tier daily quota exhausted. It resets at midnight (Pacific time). Until then, switch to Claude in Settings.");
        }
        throw new Error("Gemini quota exceeded on all models. Please wait a few minutes and try again, or switch to Claude in Settings.");
      }
      throw err;
    }
  }
  throw new Error("All Gemini models quota exceeded. Switch to Claude in Settings or try again tomorrow.");
}

async function callOllama(model, systemPrompt, messages, maxTokens) {
  const ollamaMessages = [
    { role: "system", content: systemPrompt },
    ...messages,
  ];
  await writeLog("info", "ollama", `Calling ${model} (${messages.length} msgs)`);
  const res = await fetch("http://localhost:11434/api/chat", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({
      model,
      messages: ollamaMessages,
      stream: false,
      options: { num_predict: maxTokens },
    }),
  });

  if (!res.ok) {
    const err = await res.json().catch(() => ({}));
    const msg = err.error || `Ollama error ${res.status}`;
    await writeLog("error", "ollama", msg);
    throw new Error(msg);
  }

  const data = await res.json();
  const text = data.message?.content || "";
  await writeLog("info", "ollama", `${model} OK (${text.length} chars)`);
  return text;
}

export async function callAI({ provider, claudeKey, geminiKey, ollamaModel, systemPrompt, messages, maxTokens = 4096 }) {
  await writeLog("info", "ai", `callAI provider=${provider} msgs=${messages.length}`);
  if (provider === "ollama") {
    const model = ollamaModel || "llama3.2";
    return callOllama(model, systemPrompt, messages, maxTokens);
  }
  if (provider === "gemini") {
    if (!geminiKey) throw new Error("Gemini API key not set. Add it in Settings.");
    return callGemini(geminiKey, systemPrompt, messages, maxTokens);
  }
  if (!claudeKey) throw new Error("Claude API key not set. Add it in Settings.");
  return callClaude(claudeKey, systemPrompt, messages, maxTokens);
}
