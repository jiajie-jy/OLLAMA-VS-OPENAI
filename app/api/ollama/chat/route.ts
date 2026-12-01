import { NextResponse } from "next/server"
import { politicalAnalystPrompt } from "@/lib/political-persona"

export const runtime = "nodejs"

const ollamaBaseUrl = (process.env.OLLAMA_BASE_URL ?? "http://127.0.0.1:11434").replace(/\/+$/, "")
const defaultModel = process.env.OLLAMA_MODEL ?? "deepseek-r1:8b"

type ChatMessage = {
  role: "user" | "assistant"
  content: string
}

export async function POST(request: Request) {
  let body: unknown

  try {
    body = await request.json()
  } catch {
    return NextResponse.json({ error: "El cuerpo debe ser JSON v?lido." }, { status: 400 })
  }

  if (!body || typeof body !== "object") {
    return NextResponse.json({ error: "Falta el cuerpo de la petici?n." }, { status: 400 })
  }

  const payload = body as { messages?: unknown; model?: unknown }
  if (!Array.isArray(payload.messages) || payload.messages.length === 0) {
    return NextResponse.json({ error: "Env?a al menos un mensaje." }, { status: 400 })
  }

  const messages: ChatMessage[] = []
  for (const item of payload.messages.slice(-30)) {
    if (
      !item ||
      typeof item !== "object" ||
      !["user", "assistant"].includes((item as ChatMessage).role) ||
      typeof (item as ChatMessage).content !== "string"
    ) {
      return NextResponse.json({ error: "El historial contiene un mensaje no v?lido." }, { status: 400 })
    }

    const message = item as ChatMessage
    const content = message.content.trim()
    if (content) messages.push({ role: message.role, content: content.slice(0, 8000) })
  }

  if (messages.length === 0 || messages.at(-1)?.role !== "user") {
    return NextResponse.json({ error: "El ?ltimo mensaje debe ser del usuario." }, { status: 400 })
  }

  const requestedModel = typeof payload.model === "string" ? payload.model.trim() : defaultModel
  if (!/^[a-zA-Z0-9._/-]+(?::[a-zA-Z0-9._-]+)?$/.test(requestedModel)) {
    return NextResponse.json({ error: "El nombre del modelo no es v?lido." }, { status: 400 })
  }

  try {
    const ollamaResponse = await fetch(`${ollamaBaseUrl}/api/chat`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        model: requestedModel,
        messages: [
          { role: "system", content: process.env.OLLAMA_SYSTEM_PROMPT?.trim() || politicalAnalystPrompt },
          ...messages,
        ],
        stream: false,
      }),
      cache: "no-store",
      signal: AbortSignal.timeout(180_000),
    })

    const result = await ollamaResponse.json().catch(() => null)
    if (!ollamaResponse.ok) {
      return NextResponse.json(
        { error: result?.error ?? `Ollama respondi? con estado ${ollamaResponse.status}.` },
        { status: 502 },
      )
    }

    const reply = result?.message?.content
    if (typeof reply !== "string") {
      return NextResponse.json({ error: "Ollama devolvi? una respuesta vac?a." }, { status: 502 })
    }

    return NextResponse.json({ model: result.model ?? requestedModel, message: reply })
  } catch (error) {
    const timedOut = error instanceof Error && error.name === "TimeoutError"
    return NextResponse.json(
      {
        error: timedOut
          ? "Ollama tard? demasiado en responder."
          : "No se pudo conectar con Ollama. Comprueba que est? activo en localhost:11434.",
      },
      { status: 503 },
    )
  }
}
