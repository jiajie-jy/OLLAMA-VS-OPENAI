import { politicalAnalystPrompt } from "@/lib/political-persona"

export type ReplyProvider = "ollama" | "openai" | "mistral"
export type ReplyMessage = { role: "user" | "assistant"; content: string }

const ollamaUrl = (process.env.NEXT_PUBLIC_OLLAMA_URL ?? "http://localhost:11434").replace(/\/+$/, "")
const ollamaModel = process.env.NEXT_PUBLIC_OLLAMA_MODEL ?? "deepseek-r1:8b"

async function responseError(response: Response) {
  const result = await response.json().catch(() => null)
  return result?.error ?? result?.message ?? `La petición falló (${response.status}).`
}

export async function* streamReply(
  provider: ReplyProvider,
  messages: ReplyMessage[],
  signal: AbortSignal,
): AsyncGenerator<string> {
  if (provider === "openai" || provider === "mistral") {
    const endpoint = provider === "openai" ? "/api/openai/chat" : "/api/mistral/chat"
    const response = await fetch(endpoint, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ messages }),
      cache: "no-store",
      signal,
    })

    if (!response.ok) throw new Error(await responseError(response))
    const result = await response.json().catch(() => null)
    if (typeof result?.message !== "string" || !result.message.trim()) {
      throw new Error(`${provider} devolvió una respuesta vacía.`)
    }
    yield result.message
    return
  }

  let response: Response
  try {
    response = await fetch(`${ollamaUrl}/api/chat`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        model: ollamaModel,
        messages: [{ role: "system", content: politicalAnalystPrompt }, ...messages],
        stream: true,
      }),
      cache: "no-store",
      signal,
    })
  } catch (error) {
    if (signal.aborted) throw error
    throw new Error(
      `No se pudo conectar con Ollama en ${ollamaUrl}. Comprueba que Ollama esté abierto, que el modelo ${ollamaModel} esté instalado, que OLLAMA_ORIGINS permita el dominio de esta web y que el navegador haya autorizado el acceso a la red local.`,
    )
  }

  if (!response.ok) throw new Error(await responseError(response))
  if (!response.body) {
    throw new Error("Ollama no devolvió un flujo de datos. Comprueba que la API local esté activa.")
  }

  const reader = response.body.getReader()
  const decoder = new TextDecoder()
  let buffer = ""

  const readLine = (line: string) => {
    if (!line.trim()) return ""
    let data: { message?: { content?: unknown }; error?: unknown }
    try {
      data = JSON.parse(line)
    } catch {
      throw new Error("Ollama devolvió un bloque NDJSON no válido.")
    }
    if (typeof data.error === "string") throw new Error(data.error)
    return typeof data.message?.content === "string" ? data.message.content : ""
  }

  try {
    while (true) {
      const { value, done } = await reader.read()
      buffer += decoder.decode(value, { stream: !done })
      const lines = buffer.split(/\r?\n/)
      buffer = lines.pop() ?? ""
      for (const line of lines) {
        const text = readLine(line)
        if (text) yield text
      }
      if (done) break
    }
    if (buffer.trim()) {
      const text = readLine(buffer)
      if (text) yield text
    }
  } finally {
    reader.releaseLock()
  }
}
