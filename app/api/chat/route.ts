import { NextResponse } from "next/server";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const LOCAL_HOST = /^(localhost|127\.0\.0\.1|\[::1\])(:\d+)?$/;
const LOCAL_ORIGIN = /^https?:\/\/(localhost|127\.0\.0\.1|\[::1\])(:\d+)?$/;
const MODEL = process.env.OLLAMA_MODEL || "qwen3:4b-instruct";
const GEMINI_MODEL = process.env.GEMINI_MODEL || "gemini-3.8-flash";
const OLLAMA_CHAT_URL = "http://127.0.0.1:11434/api/chat";
const GEMINI_URL = `https://generativelanguage.googleapis.com/v1beta/models/${GEMINI_MODEL}:generateContent`;
const SYSTEM_PROMPT =
  "You are Jarvis, a concise and helpful assistant. Reply in the same language as the user; if they use Telugu or Telugu transliteration, reply naturally in Telugu, preferably using Telugu script. You have no tools and cannot execute commands or control devices. Approved PC and phone commands are handled separately by a local allowlist. Never claim to have performed a device action.";

export async function POST(req: Request) {
  const host = req.headers.get("host") ?? "";
  const origin = req.headers.get("origin");
  const site = req.headers.get("sec-fetch-site");
  if (!LOCAL_HOST.test(host) || (origin && !LOCAL_ORIGIN.test(origin)) || (site && site !== "same-origin")) {
    return NextResponse.json({ error: "Forbidden." }, { status: 403 });
  }

  let body: { text?: unknown; provider?: unknown };
  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ error: "Invalid request." }, { status: 400 });
  }

  const text = typeof body.text === "string" ? body.text.trim() : "";
  if (!text || text.length > 1200) {
    return NextResponse.json({ error: "Message must be between 1 and 1200 characters." }, { status: 400 });
  }

  if (body.provider === "gemini") {
    const apiKey = process.env.GEMINI_API_KEY;
    if (!apiKey) {
      return NextResponse.json({ error: "Google Gemini isn't configured yet. Add GEMINI_API_KEY to .env.local and restart Jarvis." }, { status: 503 });
    }
    try {
      const upstream = await fetch(GEMINI_URL, {
        method: "POST",
        headers: { "content-type": "application/json", "x-goog-api-key": apiKey },
        cache: "no-store",
        signal: AbortSignal.timeout(45_000),
        body: JSON.stringify({
          systemInstruction: { parts: [{ text: SYSTEM_PROMPT }] },
          contents: [{ role: "user", parts: [{ text }] }],
          generationConfig: { temperature: 0.65, maxOutputTokens: 700 },
        }),
      });
      if (!upstream.ok) {
        return NextResponse.json({ error: "Google Gemini couldn't answer. Check the API key, model access, and quota." }, { status: 502 });
      }
      const result = (await upstream.json()) as { candidates?: { content?: { parts?: { text?: unknown }[] } }[] };
      const answer = result.candidates?.[0]?.content?.parts?.map((part) => part.text).filter((part): part is string => typeof part === "string").join("").trim();
      if (!answer) return NextResponse.json({ error: "Google Gemini returned an empty reply." }, { status: 502 });
      return NextResponse.json({ reply: answer, model: GEMINI_MODEL, provider: "gemini" });
    } catch {
      return NextResponse.json({ error: "Couldn't reach Google Gemini. Check your internet connection." }, { status: 503 });
    }
  }
  if (body.provider !== undefined && body.provider !== "ollama") {
    return NextResponse.json({ error: "Unknown chat provider." }, { status: 400 });
  }

  try {
    const upstream = await fetch(OLLAMA_CHAT_URL, {
      method: "POST",
      headers: { "content-type": "application/json" },
      cache: "no-store",
      signal: AbortSignal.timeout(120_000),
      body: JSON.stringify({
        model: MODEL,
        messages: [
          { role: "system", content: SYSTEM_PROMPT },
          { role: "user", content: text },
        ],
        stream: false,
        keep_alive: "10m",
        think: false,
        options: { temperature: 0.65, num_ctx: 4096 },
      }),
    });

    if (!upstream.ok) {
      return NextResponse.json({ error: "Ollama could not answer. Check that it is running and the model is installed." }, { status: 502 });
    }
    const result = (await upstream.json()) as { message?: { content?: unknown } };
    const answer = result.message?.content;
    if (typeof answer !== "string" || !answer.trim()) {
      return NextResponse.json({ error: "Ollama returned an empty reply." }, { status: 502 });
    }
    return NextResponse.json({ reply: answer.trim(), model: MODEL, provider: "ollama-local" });
  } catch {
    return NextResponse.json({ error: "Ollama is offline. Start the Ollama app for local AI replies." }, { status: 503 });
  }
}

