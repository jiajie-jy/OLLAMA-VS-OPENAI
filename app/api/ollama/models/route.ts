import { NextResponse } from "next/server"

export const runtime = "nodejs"

const ollamaBaseUrl = (process.env.OLLAMA_BASE_URL ?? "http://127.0.0.1:11434").replace(/\/+$/, "")

export async function GET() {
  try {
    const response = await fetch(`${ollamaBaseUrl}/api/tags`, {
      cache: "no-store",
      signal: AbortSignal.timeout(10_000),
    })

    const result = await response.json().catch(() => null)
    if (!response.ok) {
      return NextResponse.json(
        { error: result?.error ?? `Ollama respondi? con estado ${response.status}.` },
        { status: 502 },
      )
    }

    const models = Array.isArray(result?.models)
      ? result.models
          .filter(
            (model: unknown): model is { name: string } =>
              typeof model === "object" && model !== null && "name" in model && typeof model.name === "string",
          )
          .map((model: { name: string }) => model.name)
      : []

    return NextResponse.json({ models })
  } catch {
    return NextResponse.json(
      { error: "No se pudo conectar con Ollama. Comprueba que est? activo en localhost:11434." },
      { status: 503 },
    )
  }
}
