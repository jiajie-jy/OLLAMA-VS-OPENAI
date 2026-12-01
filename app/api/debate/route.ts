import { NextResponse } from "next/server"
import { politicalAnalystPrompt } from "@/lib/political-persona"
import { openAIHistorianPrompt } from "@/lib/openai-persona"
import { ireneMonteroAnalystPrompt } from "@/lib/mistral-persona"

export const runtime = "nodejs"

const ollamaBaseUrl = (process.env.OLLAMA_BASE_URL ?? "http://127.0.0.1:11434").replace(/\/+$/, "")
const ollamaModel = process.env.OLLAMA_MODEL ?? "deepseek-r1:8b"
const openAIModel = process.env.OPENAI_MODEL ?? "gpt-6.2-astra"
const mistralModel = process.env.MISTRAL_MODEL ?? "mistral-small-latest"
const lineBreak = String.fromCharCode(10)

type Speaker = "deepseek" | "openai" | "mistral"
type DebateTurn = { speaker: Speaker; round: number; content: string; final: boolean }

function getOpenAIKey() {
  return process.env.OPENAI_API_KEY ?? process.env.openai_api_key
}

function getMistralKey() {
  return process.env.MISTRAL_API_KEY
}

export async function POST(request: Request) {
  const apiKey = getOpenAIKey()?.trim()
  const mistralApiKey = getMistralKey()?.trim()
  if (!apiKey || !mistralApiKey) {
    const missing = [!apiKey && "OPENAI_API_KEY", !mistralApiKey && "MISTRAL_API_KEY"].filter(Boolean).join(" y ")
    return NextResponse.json({ error: `Falta ${missing} en next-app/.env.local.` }, { status: 503 })
  }

  let body: unknown
  try {
    body = await request.json()
  } catch {
    return NextResponse.json({ error: "El cuerpo debe ser JSON valido." }, { status: 400 })
  }

  const prompt = body && typeof body === "object" && "prompt" in body ? (body as { prompt?: unknown }).prompt : null
  if (typeof prompt !== "string" || !prompt.trim()) {
    return NextResponse.json({ error: "Escribe una pregunta o una opinion para iniciar el debate." }, { status: 400 })
  }
  if (prompt.length > 5000) {
    return NextResponse.json({ error: "La pregunta no puede superar los 5000 caracteres." }, { status: 400 })
  }

  const encoder = new TextEncoder()
  let cancelled = false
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
              send({ type: "progress", speaker, round })
              const final = round === 5
              const transcriptText = transcript
                .map((turn) => `${turn.speaker === "deepseek" ? "DeepSeek" : turn.speaker === "openai" ? "OpenAI historian" : "Mistral Irene Montero analyst"} (round ${turn.round}): ${turn.content}`)
                .join(`${lineBreak}${lineBreak}`)
              const debateInstructions = [
                "You are taking part in a structured debate about the user's question or opinion.",
                "The other debater is a political analyst with a different specialty. Engage with their actual points, not a caricature.",
                "Use concise, civil arguments. Add a new reason or evidence-based consideration each turn, avoid repetition, acknowledge valid points, and do not invent facts or sources.",
                `This is round ${round} of 5. You will speak exactly once in this round.`,
                final
                  ? "This is your fifth and final response. Give your final conclusion or epilogue: summarize your considered position, the strongest point from the other side, and where you agree or disagree. Clearly label it FINAL CONCLUSION. Do not ask a question or invite another reply."
                  : "Respond to the latest point in the transcript and leave room for the other debater to answer.",
                `The user's question or opinion:${lineBreak}${prompt.trim()}`,
                transcriptText ? `Debate transcript so far:${lineBreak}${transcriptText}` : "This is the opening round; state your position and main reasons.",
              ].join(`${lineBreak}${lineBreak}`)

              let content: string
              if (speaker === "deepseek") {
                const response = await fetch(`${ollamaBaseUrl}/api/chat`, {
                  method: "POST",
                  headers: { "Content-Type": "application/json" },
                  body: JSON.stringify({
                    model: ollamaModel,
                    messages: [
                      { role: "system", content: `${process.env.OLLAMA_SYSTEM_PROMPT?.trim() || politicalAnalystPrompt}${lineBreak}${lineBreak}Debate format: five rounds, one response per round. Keep each response under 150 words.` },
                      { role: "user", content: debateInstructions },
                    ],
                    stream: false,
                    think: false,
                    options: { num_predict: 600 },
                  }),
                  cache: "no-store",
                  signal: AbortSignal.timeout(180_000),
                })
                const result = await response.json().catch(() => null)
                if (!response.ok) throw new Error(result?.error ?? `Ollama responded with status ${response.status}.`)
                content = result?.message?.content
                if (typeof content !== "string" || !content.trim()) {
                  const reason = typeof result?.done_reason === "string" ? ` (${result.done_reason})` : ""
                  throw new Error(`DeepSeek returned no visible answer${reason}. Try the prompt again.`)
                }
              } else if (speaker === "openai") {
                const response = await fetch("https://api.openai.com/v1/responses", {
                  method: "POST",
                  headers: { Authorization: `Bearer ${apiKey}`, "Content-Type": "application/json" },
                  body: JSON.stringify({
                    model: openAIModel,
                    instructions: `${process.env.OPENAI_SYSTEM_PROMPT?.trim() || openAIHistorianPrompt}${lineBreak}${lineBreak}Debate format: five rounds, one response per round. Keep each response under 150 words.`,
                    input: debateInstructions,
                    max_output_tokens: 350,
                    store: false,
                  }),
                  cache: "no-store",
                  signal: AbortSignal.timeout(180_000),
                })
                const result = await response.json().catch(() => null)
                if (!response.ok) throw new Error(result?.error?.message ?? `OpenAI responded with status ${response.status}.`)
                const output = result?.output as Array<{ content?: Array<{ type?: string; text?: string }> }> | undefined
                content = output?.flatMap((item) => item.content ?? [])
                  .filter((part) => part.type === "output_text" && typeof part.text === "string")
                  .map((part) => part.text)
                  .join(" ")
                  .trim() ?? ""
                if (!content) throw new Error("OpenAI returned an empty response.")
              } else {
                const response = await fetch("https://api.mistral.ai/v1/chat/completions", {
                  method: "POST",
                  headers: { Authorization: `Bearer ${mistralApiKey}`, "Content-Type": "application/json" },
                  body: JSON.stringify({
                    model: mistralModel,
                    messages: [
                      { role: "system", content: `${process.env.MISTRAL_SYSTEM_PROMPT?.trim() || ireneMonteroAnalystPrompt}${lineBreak}${lineBreak}Debate format: five rounds, one response per round. Keep each response under 150 words.` },
                      { role: "user", content: debateInstructions },
                    ],
                    max_tokens: 350,
                  }),
                  cache: "no-store",
                  signal: AbortSignal.timeout(180_000),
                })
                const result = await response.json().catch(() => null)
                if (!response.ok) throw new Error(result?.message ?? result?.detail ?? `Mistral responded with status ${response.status}.`)
                content = result?.choices?.[0]?.message?.content
                if (typeof content !== "string" || !content.trim()) throw new Error("Mistral returned an empty response.")
              }

              const turn: DebateTurn = { speaker, round, content: content.trim(), final }
              transcript.push(turn)
              send({ type: "turn", turn })
            }
          }
          send({ type: "done" })
        } catch (error) {
          send({ type: "error", message: error instanceof Error ? error.message : "The debate could not be completed." })
          send({ type: "done" })
        } finally {
          if (!cancelled) controller.close()
        }
      }

      void run()
    },
    cancel() {
      cancelled = true
    },
  })

  return new Response(stream, {
    headers: {
      "Content-Type": "text/event-stream; charset=utf-8",
      "Cache-Control": "no-cache, no-transform",
      Connection: "keep-alive",
      "X-Accel-Buffering": "no",
    },
  })
}
