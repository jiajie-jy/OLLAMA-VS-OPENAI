import { NextResponse } from "next/server"
import { ireneMonteroAnalystPrompt } from "@/lib/mistral-persona"

export const runtime = "nodejs"

const defaultModel = process.env.MISTRAL_MODEL ?? "mistral-small-latest"

type ChatMessage = { role: "user" | "assistant"; content: string }

export async function POST(request: Request) {
  const apiKey = process.env.MISTRAL_API_KEY?.trim()
  if (!apiKey) {
    return NextResponse.json({ error: "Falta MISTRAL_API_KEY en la configuración del servidor." }, { status: 503 })
  }

  let body: unknown
  try {
    body = await request.json()
  } catch {
    return NextResponse.json({ error: "El cuerpo debe ser JSON válido." }, { status: 400 })
  }

  const payload = body as { messages?: unknown } | null
  if (!payload || !Array.isArray(payload.messages) || payload.messages.length === 0) {
    return NextResponse.json({ error: "Envía al menos un mensaje." }, { status: 400 })
  }

  const messages: ChatMessage[] = []
  for (const item of payload.messages.slice(-30)) {
    if (
      !item ||
      typeof item !== "object" ||
      !["user", "assistant"].includes((item as ChatMessage).role) ||
      typeof (item as ChatMessage).content !== "string"
    ) {
      return NextResponse.json({ error: "El historial contiene un mensaje no válido." }, { status: 400 })
    }
    const message = item as ChatMessage
    const content = message.content.trim()
    if (content) messages.push({ role: message.role, content: content.slice(0, 8000) })
  }

  if (messages.length === 0 || messages.at(-1)?.role !== "user") {
    return NextResponse.json({ error: "El último mensaje debe ser del usuario." }, { status: 400 })
  }

  try {
    const response = await fetch("https://api.mistral.ai/v1/chat/completions", {
      method: "POST",
      headers: { Authorization: `Bearer ${apiKey}`, "Content-Type": "application/json" },
      body: JSON.stringify({
        model: defaultModel,
        messages: [
          { role: "system", content: process.env.MISTRAL_SYSTEM_PROMPT?.trim() || ireneMonteroAnalystPrompt },
          ...messages,
        ],
        max_tokens: 350,
      }),
      cache: "no-store",
      signal: AbortSignal.timeout(180_000),
    })

    const result = await response.json().catch(() => null)
    if (!response.ok) {
      return NextResponse.json(
        { error: result?.message ?? result?.detail ?? `Mistral respondió con estado ${response.status}.` },
        { status: response.status === 401 ? 503 : 502 },
      )
    }

    const message = result?.choices?.[0]?.message?.content
    if (typeof message !== "string" || !message.trim()) {
      return NextResponse.json({ error: "Mistral devolvió una respuesta vacía." }, { status: 502 })
    }
    return NextResponse.json({ model: defaultModel, message })
  } catch (error) {
    const timedOut = error instanceof Error && error.name === "TimeoutError"
    return NextResponse.json(
      { error: timedOut ? "Mistral tardó demasiado en responder." : "No se pudo conectar con Mistral." },
      { status: 503 },
    )
  }
}
