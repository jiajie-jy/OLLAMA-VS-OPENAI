import { randomUUID } from "node:crypto"
import { NextResponse } from "next/server"
import { politicalAnalystPrompt } from "@/lib/political-persona"
import { openAIHistorianPrompt } from "@/lib/openai-persona"
import { ireneMonteroAnalystPrompt } from "@/lib/mistral-persona"
import { isBoopFaceState, PERSONALITIES, type DebatePersonality } from "@/lib/boopface-states"

export const runtime = "nodejs"
const ollamaUrl = (process.env.OLLAMA_BASE_URL ?? "http://127.0.0.1:11434").replace(/\/+$/, "")
type Provider = "OpenAI" | "Mistral" | "DeepSeek (Ollama)"
type Speaker = "openai" | "mistral"
type ProfilePair = { openai: DebatePersonality; mistral: DebatePersonality }
type RawTurn = { speaker: Speaker; profile_id: DebatePersonality; text: string; expression: string; round: number }

class IntegrationError extends Error {
  constructor(readonly provider: Provider, readonly stage: string, readonly status: number, message: string) { super(message) }
}
function errorResponse(error: IntegrationError, requestId: string, partial?: { question: string; turns: RawTurn[] }) {
  console.error("[debate]", JSON.stringify({ requestId, event: "failure", provider: error.provider, stage: error.stage, status: error.status }))
  return NextResponse.json({ error: { provider: error.provider, stage: error.stage, message: error.message, request_id: requestId }, ...(partial?.turns.length ? { partial_result: partial } : {}) }, { status: error.status })
}
function cleanModelText(value: string): string {
  return value
    .replace(/\\([*_`])/g, "$1")
    .replace(/\*\*/g, "")
    .replace(/&#x20;|&#32;|&nbsp;/gi, " ")
    .replace(/\u00a0/g, " ")
    .trim()
}
function extractModelText(raw: string): string {
  const field = /"texto"\s*:\s*"/.exec(raw)
  if (!field || field.index === undefined) return cleanModelText(raw)
  const start = field.index + field[0].length
  let value = ""
  for (let i = start; i < raw.length; i++) {
    const char = raw[i]
    if (char === "\\") {
      const next = raw[++i]
      if (next === undefined) break
      if (next === "n") value += "\n"
      else if (next === "r") value += "\r"
      else if (next === "t") value += "\t"
      else if (next === "b") value += "\b"
      else if (next === "f") value += "\f"
      else if (next === "u" && /^[0-9a-f]{4}$/i.test(raw.slice(i + 1, i + 5))) {
        value += String.fromCharCode(parseInt(raw.slice(i + 1, i + 5), 16))
        i += 4
      } else value += next
      continue
    }
    if (char === '"' && /^\s*(?:,|})/.test(raw.slice(i + 1))) break
    value += char
  }
  return cleanModelText(value)
}
function parseObject(raw: string, provider: Provider, stage: string) {
  try {
    return JSON.parse(raw.trim().replace(/^\x60{3}(?:json)?\s*/i, "").replace(/\s*\x60{3}$/, "")) as Record<string, unknown>
  } catch {
    if (stage.startsWith("turn_")) return { texto: extractModelText(raw), expresion: "think" }
    throw new IntegrationError(provider, stage + ".parse", 502, provider + " devolvio una respuesta JSON no valida.")
  }
}
function outputText(result: any): string {
  return result?.output?.flatMap((x: any) => x.content ?? []).filter((x: any) => x.type === "output_text").map((x: any) => x.text).join("\n").trim() ?? ""
}
function list(value: unknown): string[] {
  return Array.isArray(value) ? value.filter((x): x is string => typeof x === "string" && x.trim().length > 0).map(x => cleanModelText(x)) : []
}
function flattenText(value: unknown): string { return typeof value === "string" ? cleanModelText(value) : typeof value === "number" || typeof value === "boolean" ? String(value) : Array.isArray(value) ? value.map(flattenText).filter(Boolean).join("; ") : value && typeof value === "object" ? Object.entries(value).map(([key, item]) => { const text = flattenText(item); return text ? key.replaceAll("_", " ") + ": " + text : "" }).filter(Boolean).join("\n") : "" }
function providerBase(speaker: "openai" | "mistral" | "deepseek") {
  return speaker === "openai" ? (process.env.OPENAI_SYSTEM_PROMPT?.trim() || openAIHistorianPrompt)
    : speaker === "mistral" ? (process.env.MISTRAL_SYSTEM_PROMPT?.trim() || ireneMonteroAnalystPrompt)
      : (process.env.OLLAMA_SYSTEM_PROMPT?.trim() || politicalAnalystPrompt)
}
async function requestModel(args: {
  requestId: string; speaker: "openai" | "mistral" | "deepseek"; stage: string;
  system: string; prompt: string; requestSignal: AbortSignal;
}): Promise<string> {
  const { requestId, speaker, stage, system, prompt, requestSignal } = args
  const provider: Provider = speaker === "openai" ? "OpenAI" : speaker === "mistral" ? "Mistral" : "DeepSeek (Ollama)"
  const started = Date.now()
  console.info("[debate]", JSON.stringify({ requestId, event: "call_start", provider, stage }))
  const signal = AbortSignal.any([requestSignal, AbortSignal.timeout(90000)])
  try {
    let response: Response
    if (speaker === "openai") {
      const key = process.env.OPENAI_API_KEY ?? process.env.openai_api_key
      if (!key?.trim()) throw new IntegrationError(provider, "configuration", 503, "Falta OPENAI_API_KEY en el entorno del servidor.")
      response = await fetch("https://api.openai.com/v1/responses", {
        method: "POST", headers: { Authorization: "Bearer " + key.trim(), "Content-Type": "application/json" },
        body: JSON.stringify({ model: process.env.OPENAI_MODEL ?? "gpt-6.2-astra", instructions: system, input: prompt, text: { format: { type: "json_object" } }, max_output_tokens: 700, store: false }),
        cache: "no-store", signal,
      })
    } else if (speaker === "mistral") {
      const key = process.env.MISTRAL_API_KEY
      if (!key?.trim()) throw new IntegrationError(provider, "configuration", 503, "Falta MISTRAL_API_KEY en el entorno del servidor.")
      response = await fetch("https://api.mistral.ai/v1/chat/completions", {
        method: "POST", headers: { Authorization: "Bearer " + key.trim(), "Content-Type": "application/json" },
        body: JSON.stringify({ model: process.env.MISTRAL_MODEL ?? "mistral-small-latest", messages: [{ role: "system", content: system }, { role: "user", content: prompt }], response_format: { type: "json_object" }, max_tokens: 700 }),
        cache: "no-store", signal,
      })
    } else {
      response = await fetch(ollamaUrl + "/api/chat", {
        method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ model: process.env.OLLAMA_MODEL ?? "deepseek-r1:8b", messages: [{ role: "system", content: system }, { role: "user", content: prompt }], format: "json", stream: false, think: false, options: { num_predict: 1200 } }),
        cache: "no-store", signal,
      })
    }
    const data = await response.json().catch(() => null)
    if (!response.ok) throw new IntegrationError(provider, stage, 502, provider + " respondio con estado " + response.status + ".")
    const raw = speaker === "openai" ? outputText(data) : speaker === "mistral" ? data?.choices?.[0]?.message?.content : data?.message?.content
    if (typeof raw !== "string" || !raw.trim()) throw new IntegrationError(provider, stage + ".empty", 502, provider + " devolvio una respuesta vacia.")
    console.info("[debate]", JSON.stringify({ requestId, event: "call_success", provider, stage, duration_ms: Date.now() - started }))
    return raw
  } catch (error) {
    if (error instanceof IntegrationError) throw error
    if (requestSignal.aborted) throw error
    const timedOut = error instanceof Error && (error.name === "TimeoutError" || error.name === "AbortError")
    throw new IntegrationError(provider, timedOut ? stage + ".timeout" : stage + ".connection", timedOut ? 504 : 502,
      timedOut ? provider + " agoto el tiempo de espera." : provider + " no esta disponible o no se pudo establecer conexion.")
  }
}
export async function POST(request: Request) {
  const requestId = randomUUID()
  let body: unknown
  try { body = await request.json() } catch {
    return NextResponse.json({ error: { provider: "server", stage: "validation.json", message: "El cuerpo debe ser JSON valido.", request_id: requestId } }, { status: 400 })
  }
  const input = body && typeof body === "object" ? body as { prompt?: unknown; personalities?: unknown } : {}
  const question = typeof input.prompt === "string" ? input.prompt.trim() : ""
  if (!question) return NextResponse.json({ error: { provider: "server", stage: "validation.prompt", message: "Escribe una pregunta para iniciar el debate.", request_id: requestId } }, { status: 400 })
  if (question.length > 5000) return NextResponse.json({ error: { provider: "server", stage: "validation.prompt", message: "La pregunta supera los 5000 caracteres.", request_id: requestId } }, { status: 400 })
  const raw = input.personalities && typeof input.personalities === "object" ? input.personalities as Record<string, unknown> : {}
  if (typeof raw.openai !== "string" || !Object.hasOwn(PERSONALITIES, raw.openai) || typeof raw.mistral !== "string" || !Object.hasOwn(PERSONALITIES, raw.mistral)) {
    return NextResponse.json({ error: { provider: "server", stage: "validation.personalities", message: "Selecciona un perfil valido para OpenAI y Mistral.", request_id: requestId } }, { status: 400 })
  }
  const profiles: ProfilePair = { openai: raw.openai as DebatePersonality, mistral: raw.mistral as DebatePersonality }
  if (!(process.env.OPENAI_API_KEY ?? process.env.openai_api_key)?.trim() || !process.env.MISTRAL_API_KEY?.trim()) {
    return NextResponse.json({ error: { provider: "server", stage: "configuration", message: "Falta configurar OPENAI_API_KEY o MISTRAL_API_KEY en el entorno del servidor.", request_id: requestId } }, { status: 503 })
  }
  console.info("[debate]", JSON.stringify({ requestId, event: "debate_start", profiles }))
  const turns: RawTurn[] = []
  try {
    for (let round = 1; round <= 4; round++) {
      const speaker: Speaker = round % 2 === 1 ? "openai" : "mistral"
      const profileId = profiles[speaker]
      const profile = PERSONALITIES[profileId]
      const transcript = turns.map(t => t.speaker + " (" + PERSONALITIES[t.profile_id].label + "): " + t.text).join("\n\n")
      const instructions = [
        "Pregunta: " + question,
        "Eres " + (speaker === "openai" ? "OpenAI" : "Mistral") + ", participante en el turno " + round + " de 4.",
        "Aplica el perfil " + profile.label + ": " + profile.instruction,
        "Responde a los argumentos anteriores, aporta razones nuevas, reconoce puntos validos y no inventes fuentes.",
        transcript ? "Debate hasta ahora:\n" + transcript : "Abre el debate exponiendo tu postura y razones principales.",
        "Devuelve JSON con texto como cadena y expresion.",
      ].join("\n\n")
      const system = providerBase(speaker) + "\n\nPerfil elegido: " + profile.label + ". " + profile.instruction + "\n\nResponde en el idioma de la pregunta. Devuelve solo JSON valido."
      const rawTurn = parseObject(await requestModel({ requestId, speaker, stage: "turn_" + round, system, prompt: instructions, requestSignal: request.signal }), speaker === "openai" ? "OpenAI" : "Mistral", "turn_" + round)
      const turnText = flattenText(rawTurn.texto ?? rawTurn); if (!turnText) throw new IntegrationError(speaker === "openai" ? "OpenAI" : "Mistral", "turn_" + round + ".parse", 502, "El proveedor no devolvio el texto del turno.")
      turns.push({ speaker, profile_id: profileId, text: turnText, expression: isBoopFaceState(rawTurn.expresion) ? rawTurn.expresion : "think", round })
    }
    const transcript = turns.map(t => t.speaker + " (" + PERSONALITIES[t.profile_id].label + "): " + t.text).join("\n\n")
    const synthesisRaw = parseObject(await requestModel({
      requestId, speaker: "deepseek", stage: "synthesis", requestSignal: request.signal,
      system: providerBase("deepseek") + "\n\nEres la moderadora neutral. Devuelve unicamente JSON valido.",
      prompt: [
        "Pregunta: " + question,
        "Sintetiza las cuatro intervenciones sin tomar partido.",
        "Transcripcion completa:\n" + transcript,
        'Devuelve JSON con "texto" (resumen), "acuerdos" (lista), "desacuerdos" (lista), "pregunta_abierta" (una cuestion concreta pendiente) y "expresion". No inventes atribuciones ni acuerdos.',
      ].join("\n\n"),
    }), "DeepSeek (Ollama)", "synthesis")
    if (typeof synthesisRaw.texto !== "string" || !synthesisRaw.texto.trim() || typeof synthesisRaw.pregunta_abierta !== "string") {
      throw new IntegrationError("DeepSeek (Ollama)", "synthesis.parse", 502, "DeepSeek no devolvio la sintesis estructurada requerida.")
    }
    const synthesis = { speaker: "deepseek", text: cleanModelText(synthesisRaw.texto), agreements: list(synthesisRaw.acuerdos), disagreements: list(synthesisRaw.desacuerdos), open_question: cleanModelText(synthesisRaw.pregunta_abierta) }
    console.info("[debate]", JSON.stringify({ requestId, event: "debate_complete", turn_count: turns.length, synthesis: true }))
    return NextResponse.json({ request_id: requestId, question, turns, synthesis })
  } catch (error) {
    if (error instanceof IntegrationError) return errorResponse(error, requestId, { question, turns })
    console.error("[debate]", JSON.stringify({ requestId, event: "failure", provider: "server", stage: "unexpected" }))
    return NextResponse.json({ error: { provider: "server", stage: "unexpected", message: "Fallo inesperado al coordinar el debate.", request_id: requestId } }, { status: 500 })
  }
}
