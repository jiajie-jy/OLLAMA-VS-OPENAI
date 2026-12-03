import { NextResponse } from "next/server"
import { politicalAnalystPrompt } from "@/lib/political-persona"
import { openAIHistorianPrompt } from "@/lib/openai-persona"
import { ireneMonteroAnalystPrompt } from "@/lib/mistral-persona"
import { isBoopFaceState, PERSONALITIES, type DebatePersonality } from "@/lib/boopface-states"

export const runtime = "nodejs"

const ollamaBaseUrl = (process.env.OLLAMA_BASE_URL ?? "http://127.0.0.1:11434").replace(/\/+$/, "")
const ollamaModel = process.env.OLLAMA_MODEL ?? "deepseek-r1:8b"
const openAIModel = process.env.OPENAI_MODEL ?? "gpt-6.2-astra"
const mistralModel = process.env.MISTRAL_MODEL ?? "mistral-small-latest"
const lineBreak = String.fromCharCode(10)

type Speaker = "deepseek" | "openai" | "mistral"
type DebateTurn = {
  modelo: Speaker
  personalidad: DebatePersonality
  texto: string
  expresion: string
  round: number
  final: boolean
}

function parseModelTurn(raw: string): { texto: string; expresion: string } {
  const trimmed = raw.trim()
  const cleaned = trimmed.replace(/^```(?:json)?\s*/i, "").replace(/\s*```$/, "")
  try {
    const parsed: unknown = JSON.parse(cleaned)
    if (!parsed || typeof parsed !== "object") return { texto: trimmed, expresion: "idle" }
    const record = parsed as { texto?: unknown; expresion?: unknown }
    const texto = typeof record.texto === "string" && record.texto.trim() ? record.texto.trim() : trimmed
    return { texto, expresion: isBoopFaceState(record.expresion) ? record.expresion : "idle" }
  } catch {
    return { texto: trimmed, expresion: "idle" }
  }
}

function getTextOutput(result: any): string {
  const output = result?.output as Array<{ content?: Array<{ type?: string; text?: string }> }> | undefined
  return output?.flatMap((item) => item.content ?? [])
    .filter((part) => part.type === "output_text" && typeof part.text === "string")
    .map((part) => part.text)
    .join("\n").trim() ?? ""
}

function getOpenAIKey() {
  return process.env.OPENAI_API_KEY ?? process.env.openai_api_key
}

export async function POST(request: Request) {
  let body: unknown
  try {
    body = await request.json()
  } catch {
    return NextResponse.json({ error: "El cuerpo debe ser JSON válido." }, { status: 400 })
  }
  const input = body && typeof body === "object" ? body as { prompt?: unknown; personality?: unknown } : {}
  const prompt = typeof input.prompt === "string" ? input.prompt.trim() : ""
  if (!prompt) return NextResponse.json({ error: "Escribe una pregunta para iniciar el debate." }, { status: 400 })
  if (prompt.length > 5000) return NextResponse.json({ error: "La pregunta no puede superar los 5000 caracteres." }, { status: 400 })
  const personality = input.personality
  if (typeof personality !== "string" || !Object.hasOwn(PERSONALITIES, personality)) {
    return NextResponse.json({ error: "Selecciona una personalidad válida." }, { status: 400 })
  }

  const apiKey = getOpenAIKey()?.trim()
  const mistralApiKey = process.env.MISTRAL_API_KEY?.trim()
  if (!apiKey || !mistralApiKey) {
    const missing = [!apiKey && "OPENAI_API_KEY", !mistralApiKey && "MISTRAL_API_KEY"].filter(Boolean).join(" y ")
    return NextResponse.json({ error: `Falta ${missing} en next-app/.env.local.` }, { status: 503 })
  }

  const selectedPersonality = personality as DebatePersonality
  const personalityPrompt = PERSONALITIES[selectedPersonality].instruction
  const encoder = new TextEncoder()
  let cancelled = false
  const abortController = new AbortController()
  request.signal.addEventListener("abort", () => abortController.abort(), { once: true })
  const stream = new ReadableStream<Uint8Array>({
    start(controller) {
      const send = (event: Record<string, unknown>) => {
        if (!cancelled) controller.enqueue(encoder.encode(`data: ${JSON.stringify(event)}${lineBreak}${lineBreak}`))
      }
      const transcript: DebateTurn[] = []
      const run = async () => {
        try {
          for (let round = 1; round <= 5; round += 1) {
            for (const speaker of ["deepseek", "openai", "mistral"] as const) {
              if (abortController.signal.aborted) return
              send({ type: "progress", speaker, round })
              const final = round === 5
              const transcriptText = transcript
                .map((turn) => `${turn.modelo} (${PERSONALITIES[turn.personalidad].label}, ronda ${turn.round}): ${turn.texto}`)
                .join(`${lineBreak}${lineBreak}`)
              const debateInstructions = [
                "Participas en un debate estructurado sobre la pregunta del usuario.",
                "Responde en el idioma de la pregunta. Sé civil, conciso, aporta razones nuevas y responde a los argumentos reales del diálogo. No inventes datos, citas ni fuentes.",
                `Tu personalidad seleccionada es ${PERSONALITIES[selectedPersonality].label}: ${personalityPrompt}`,
                speaker === "deepseek" ? "Además de participar como analista política, eres la MODERADORA: encuadra el debate con imparcialidad, señala acuerdos y desacuerdos emergentes y ayuda a mantener la conversación centrada." : "",
                `Esta es la ronda ${round} de 5. Hablas una vez en esta ronda.`,
                final ? "Es tu intervención final: sintetiza tu postura, el argumento más sólido de los demás y dónde coincides o discrepas. Incluye la etiqueta FINAL CONCLUSION en el texto." : "Contesta los puntos más recientes y deja espacio a los demás.",
                `Pregunta original:${lineBreak}${prompt}`,
                transcriptText ? `Intervenciones anteriores:${lineBreak}${transcriptText}` : "Abre el debate exponiendo tu posición y razones principales.",
                `Devuelve únicamente un objeto JSON válido con este formato: {"texto":"tu intervención","expresion":"estado"}. La expresión debe ser exactamente uno de estos 28 valores: idle, bored, waiting-spin, waiting-wrap, waiting-wave, input, affirm, success, failure, wary, inspect, observe, think, ponder, bow, angry, refuse, shake, surprise, love, wink, smug, bounce, smug-bounce, dizzy, random, sleep, wake. Elige la expresión que mejor refleje el tono de ESTA intervención y su reacción a los argumentos previos. Usa wary para dudas, affirm al reconocer evidencia convincente, think o ponder al analizar, y evita repetir por sistema la misma emoción.`,
              ].filter(Boolean).join(`${lineBreak}${lineBreak}`)
              const signal = AbortSignal.any([abortController.signal, AbortSignal.timeout(180_000)])
              const systemBase = speaker === "deepseek"
                ? process.env.OLLAMA_SYSTEM_PROMPT?.trim() || politicalAnalystPrompt
                : speaker === "openai"
                  ? process.env.OPENAI_SYSTEM_PROMPT?.trim() || openAIHistorianPrompt
                  : process.env.MISTRAL_SYSTEM_PROMPT?.trim() || ireneMonteroAnalystPrompt
              const system = `${systemBase}${lineBreak}${lineBreak}Personalidad de este debate: ${personalityPrompt}${lineBreak}${lineBreak}Devuelve solo JSON con las claves texto y expresion. La expresión debe pertenecer al catálogo indicado por el usuario.`
              let raw: string
              if (speaker === "deepseek") {
                const response = await fetch(`${ollamaBaseUrl}/api/chat`, {
                  method: "POST", headers: { "Content-Type": "application/json" },
                  body: JSON.stringify({ model: ollamaModel, messages: [{ role: "system", content: system }, { role: "user", content: debateInstructions }], format: "json", stream: false, think: false, options: { num_predict: 800 } }),
                  cache: "no-store", signal,
                })
                const result = await response.json().catch(() => null)
                if (!response.ok) throw new Error(result?.error ?? `Ollama respondió con estado ${response.status}.`)
                raw = result?.message?.content
              } else if (speaker === "openai") {
                const response = await fetch("https://api.openai.com/v1/responses", {
                  method: "POST", headers: { Authorization: `Bearer ${apiKey}`, "Content-Type": "application/json" },
                  body: JSON.stringify({ model: openAIModel, instructions: system, input: debateInstructions, text: { format: { type: "json_object" } }, max_output_tokens: 500, store: false }),
                  cache: "no-store", signal,
                })
                const result = await response.json().catch(() => null)
                if (!response.ok) throw new Error(result?.error?.message ?? `OpenAI respondió con estado ${response.status}.`)
                raw = getTextOutput(result)
              } else {
                const response = await fetch("https://api.mistral.ai/v1/chat/completions", {
                  method: "POST", headers: { Authorization: `Bearer ${mistralApiKey}`, "Content-Type": "application/json" },
                  body: JSON.stringify({ model: mistralModel, messages: [{ role: "system", content: system }, { role: "user", content: debateInstructions }], response_format: { type: "json_object" }, max_tokens: 500 }),
                  cache: "no-store", signal,
                })
                const result = await response.json().catch(() => null)
                if (!response.ok) throw new Error(result?.message ?? result?.detail ?? `Mistral respondió con estado ${response.status}.`)
                raw = result?.choices?.[0]?.message?.content
              }
              if (typeof raw !== "string" || !raw.trim()) throw new Error(`${speaker} devolvió una respuesta vacía.`)
              const parsed = parseModelTurn(raw)
              const turn: DebateTurn = { modelo: speaker, personalidad: selectedPersonality, ...parsed, round, final }
              transcript.push(turn)
              send({ type: "turn", turn })
            }
          }
          send({ type: "done" })
        } catch (error) {
          if (!abortController.signal.aborted) send({ type: "error", message: error instanceof Error ? error.message : "No se pudo completar el debate." })
          send({ type: "done" })
        } finally {
          if (!cancelled) controller.close()
        }
      }
      void run()
    },
    cancel() {
      cancelled = true
      abortController.abort()
    },
  })

  return new Response(stream, { headers: { "Content-Type": "text/event-stream; charset=utf-8", "Cache-Control": "no-cache, no-transform", Connection: "keep-alive", "X-Accel-Buffering": "no" } })
}