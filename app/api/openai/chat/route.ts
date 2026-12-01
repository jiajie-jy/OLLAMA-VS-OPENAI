import { NextResponse } from "next/server"
import { openAIHistorianPrompt } from "@/lib/openai-persona"

export const runtime = "nodejs"

const defaultModel = process.env.OPENAI_MODEL ?? "gpt-6.2-astra"

type ChatMessage = {
  role: "user" | "assistant"
  content: string
}

function getApiKey() {
  return process.env.OPENAI_API_KEY ?? process.env.openai_api_key
}

export async function GET() {
  return NextResponse.json({
    configured: Boolean(getApiKey()?.trim()),
    model: defaultModel,
    persona: "Historiadora del nazismo",
  })
}

export async function POST(request: Request) {
  const apiKey = getApiKey()?.trim()
  if (!apiKey) {
    return NextResponse.json(
      { error: "Falta OPENAI_API_KEY en next-app/.env.local. Agregala y reinicia Next.js." },
      { status: 503 },
    )
  }

  let body: unknown
  try {
    body = await request.json()
  } catch {
    return NextResponse.json({ error: "El cuerpo debe ser JSON valido." }, { status: 400 })
  }

  if (!body || typeof body !== "object") {
    return NextResponse.json({ error: "Falta el cuerpo de la peticion." }, { status: 400 })
  }

  const payload = body as { messages?: unknown }
  if (!Array.isArray(payload.messages) || payload.messages.length === 0) {
    return NextResponse.json({ error: "Envia al menos un mensaje." }, { status: 400 })
  }

  const messages: ChatMessage[] = []
  for (const item of payload.messages.slice(-30)) {
    if (
      !item ||
      typeof item !== "object" ||
      !["user", "assistant"].includes((item as ChatMessage).role) ||
      typeof (item as ChatMessage).content !== "string"
    ) {
      return NextResponse.json({ error: "El historial contiene un mensaje no valido." }, { status: 400 })
    }

    const message = item as ChatMessage
    const content = message.content.trim()
    if (content) messages.push({ role: message.role, content: content.slice(0, 8000) })
  }

  if (messages.length === 0 || messages.at(-1)?.role !== "user") {
    return NextResponse.json({ error: "El ultimo mensaje debe ser del usuario." }, { status: 400 })
  }

  try {
    const response = await fetch("https://api.openai.com/v1/responses", {
      method: "POST",
      headers: {
        Authorization: `Bearer ${apiKey}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        model: defaultModel,
        instructions: process.env.OPENAI_SYSTEM_PROMPT?.trim() || openAIHistorianPrompt,
        input: messages,
        store: false,
      }),
      cache: "no-store",
      signal: AbortSignal.timeout(180_000),
    })

    const result = await response.json().catch(() => null)
    if (!response.ok) {
      return NextResponse.json(
        { error: result?.error?.message ?? `OpenAI respondio con estado ${response.status}.` },
        { status: response.status === 401 ? 503 : 502 },
      )
    }

    const output = result?.output as Array<{
      content?: Array<{ type?: string; text?: string }>
    }> | undefined
    const message = output
      ?.flatMap((item) => item.content ?? [])
      .filter((part) => part.type === "output_text" && typeof part.text === "string")
      .map((part) => part.text)
      .join(" ")
      .trim()

    if (!message) {
      return NextResponse.json({ error: "OpenAI devolvio una respuesta vacia." }, { status: 502 })
    }

    return NextResponse.json({ model: defaultModel, message })
  } catch (error) {
    const timedOut = error instanceof Error && error.name === "TimeoutError"
    return NextResponse.json(
      { error: timedOut ? "OpenAI tardo demasiado en responder." : "No se pudo conectar con OpenAI." },
      { status: 503 },
    )
  }
}
