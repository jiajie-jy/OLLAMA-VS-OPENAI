"use client"

import { useEffect, useMemo, useRef, useState, type FormEvent, type KeyboardEvent } from "react"
import { ArrowDown, ArrowUp, AudioLines, ChevronLeft, ChevronRight, Command, FlaskConical, Sparkles } from "lucide-react"
import BoopFace, { type AvatarModel } from "@/components/boopface"
import { BOOPFACE_STATES, BOOPFACE_STATE_LABELS, PERSONALITIES, type BoopFaceState, type DebatePersonality } from "@/lib/boopface-states"

type Speaker = AvatarModel
type DebateTurn = {
  modelo: Speaker
  personalidad: DebatePersonality
  texto: string
  expresion: BoopFaceState
  round: number
  final: boolean
}
type Debate = { prompt: string; turns: DebateTurn[]; error?: string; demo?: boolean }
type Progress = { speaker: Speaker; round: number }
type VisibleTurn = { key: string; debateIndex: number; turnIndex: number; turn: DebateTurn }

const speakers: Speaker[] = ["deepseek", "openai", "mistral"]
const speakerName: Record<Speaker, string> = { deepseek: "DeepSeek", openai: "OpenAI", mistral: "Mistral" }
const suggestions = ["¿Debería ser obligatorio votar?", "¿Las redes sociales fortalecen la democracia?", "¿Cómo equilibrar seguridad y libertad?"]
const demoLines: Record<BoopFaceState, string> = {
  idle: "Empecemos por definir con claridad la pregunta y los criterios para valorar las propuestas.",
  bored: "La conversación se estanca si repetimos los mismos argumentos; veamos qué dato falta.",
  "waiting-spin": "Estoy preparando una respuesta y revisando cómo encaja con lo dicho hasta ahora.",
  "waiting-wrap": "Déjame ordenar las razones antes de continuar.",
  "waiting-wave": "Escucho las perspectivas y enseguida vuelvo al diálogo.",
  input: "Hay una nueva cuestión que conviene incorporar al análisis.",
  affirm: "Ese argumento aporta una evidencia pertinente y merece ser reconocido.",
  success: "Hemos aclarado un punto clave del debate.",
  failure: "La información disponible no alcanza para sostener esa conclusión.",
  wary: "La propuesta es interesante, pero todavía no vemos evidencia suficiente de que funcione en todos los contextos.",
  inspect: "Voy a examinar el supuesto causal que conecta esta medida con el resultado esperado.",
  observe: "El efecto puede cambiar según la población y las instituciones implicadas.",
  think: "Comparemos primero los objetivos declarados con los resultados observables.",
  ponder: "Hay que sopesar el beneficio inmediato frente a los costes a largo plazo.",
  bow: "Agradezco la precisión de esa objeción; mejora la discusión.",
  angry: "No debemos presentar una afirmación sin respaldo como si fuera un hecho probado.",
  refuse: "No puedo aceptar esa premisa sin una fuente verificable.",
  shake: "Ese enfoque deja fuera una parte importante del problema.",
  surprise: "Ese dato cambia de forma significativa el marco que estábamos usando.",
  love: "Es valioso encontrar un principio compartido incluso desde posiciones distintas.",
  wink: "Una buena pregunta puede abrir más caminos que una respuesta rápida.",
  smug: "La comparación confirma una parte de la hipótesis, aunque no toda.",
  bounce: "Hemos encontrado una forma concreta de avanzar.",
  "smug-bounce": "La síntesis recoge lo mejor de ambas propuestas.",
  dizzy: "Hay demasiadas variables mezcladas; separémoslas antes de concluir.",
  random: "Probemos otra perspectiva: ¿quién asume el coste de esta decisión?",
  sleep: "Dejemos esta cuestión en pausa hasta contar con evidencia mejor.",
  wake: "Retomemos el debate con el nuevo dato sobre la mesa.",
}

export default function OllamaChat() {
  const [debates, setDebates] = useState<Debate[]>([])
  const [draft, setDraft] = useState("")
  const [personality, setPersonality] = useState<DebatePersonality>("analitica")
  const [isLoading, setIsLoading] = useState(false)
  const [progress, setProgress] = useState<Progress | null>(null)
  const [error, setError] = useState("")
  const [activeTurnKey, setActiveTurnKey] = useState("")
  const scrollRef = useRef<HTMLDivElement>(null)
  const abortRef = useRef<AbortController | null>(null)

  const allTurns = useMemo<VisibleTurn[]>(() => debates.flatMap((debate, debateIndex) => debate.turns.map((turn, turnIndex) => ({
    key: `${debateIndex}:${turnIndex}`, debateIndex, turnIndex, turn,
  }))), [debates])
  const activeIndex = allTurns.findIndex((entry) => entry.key === activeTurnKey)
  const activeTurn = activeIndex >= 0 ? allTurns[activeIndex].turn : null
  const activeSpeaker = progress?.speaker ?? activeTurn?.modelo ?? null

  useEffect(() => {
    if (progress) return
    const activeElement = scrollRef.current?.querySelector<HTMLElement>("[data-active='true']")
    activeElement?.scrollIntoView({ block: "nearest", behavior: window.matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth" })
  }, [activeTurnKey, progress])

  useEffect(() => () => abortRef.current?.abort(), [])

  async function startDebate(rawText: string) {
    const prompt = rawText.trim()
    if (!prompt || isLoading) return

    const debateIndex = debates.length
    setDebates((current) => [...current, { prompt, turns: [] }])
    setDraft("")
    setError("")
    setIsLoading(true)
    setProgress({ speaker: "deepseek", round: 1 })
    const controller = new AbortController()
    abortRef.current = controller

    try {
      const response = await fetch("/api/debate", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ prompt, personality }),
        cache: "no-store",
        signal: controller.signal,
      })
      if (!response.ok) {
        const result = await response.json().catch(() => null)
        throw new Error(result?.error ?? `La petición falló (${response.status}).`)
      }
      if (!response.body) throw new Error("El servidor no inició el flujo del debate.")

      const reader = response.body.getReader()
      const decoder = new TextDecoder()
      let buffer = ""
      let turnCount = 0
      const processBlock = (block: string) => {
        const payload = block.split(/\r?\n/).filter((line) => line.startsWith("data:")).map((line) => line.slice(5).trim()).join("\n")
        if (!payload) return
        const event = JSON.parse(payload) as { type?: string; speaker?: Speaker; round?: number; turn?: DebateTurn; message?: string }
        if (event.type === "progress" && event.speaker && event.round) {
          setProgress({ speaker: event.speaker, round: event.round })
        } else if (event.type === "turn" && event.turn) {
          const turnIndex = turnCount++
          setDebates((current) => current.map((debate, index) => index === debateIndex ? { ...debate, turns: [...debate.turns, event.turn!] } : debate))
          setActiveTurnKey(`${debateIndex}:${turnIndex}`)
          setProgress(null)
        } else if (event.type === "error") {
          const message = event.message ?? "No se pudo completar el debate."
          setError(message)
          setDebates((current) => current.map((debate, index) => index === debateIndex ? { ...debate, error: message } : debate))
        }
      }
      while (true) {
        const { value, done } = await reader.read()
        buffer += decoder.decode(value, { stream: !done })
        const blocks = buffer.split(/\r?\n\r?\n/)
        buffer = blocks.pop() ?? ""
        for (const block of blocks) processBlock(block)
        if (done) break
      }
      if (buffer.trim()) processBlock(buffer)
      reader.releaseLock()
    } catch (caught) {
      if (!controller.signal.aborted) {
        const message = caught instanceof Error ? caught.message : "No se pudo completar el debate."
        setError(message)
        setDebates((current) => current.map((debate, index) => index === debateIndex ? { ...debate, error: message } : debate))
      }
    } finally {
      if (abortRef.current === controller) abortRef.current = null
      setProgress(null)
      setIsLoading(false)
    }
  }

  async function startExpressionDemo() {
    if (isLoading) return
    const debateIndex = debates.length
    setDebates((current) => [...current, { prompt: "Modo de prueba · recorrido de las 28 expresiones", turns: [], demo: true }])
    setIsLoading(true)
    setError("")
    for (let index = 0; index < BOOPFACE_STATES.length; index += 1) {
      const expression = BOOPFACE_STATES[index]
      const modelo = speakers[index % speakers.length]
      const turn: DebateTurn = {
        modelo,
        personalidad: personality,
        texto: demoLines[expression],
        expresion: expression,
        round: Math.floor(index / speakers.length) + 1,
        final: false,
      }
      await new Promise((resolve) => window.setTimeout(resolve, 330))
      setDebates((current) => current.map((debate, entryIndex) => entryIndex === debateIndex ? { ...debate, turns: [...debate.turns, turn] } : debate))
      setActiveTurnKey(`${debateIndex}:${index}`)
    }
    setIsLoading(false)
  }

  function selectTurn(index: number) {
    const entry = allTurns[index]
    if (entry) setActiveTurnKey(entry.key)
  }

  function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    void startDebate(draft)
  }

  function handleKeyDown(event: KeyboardEvent<HTMLTextAreaElement>) {
    if (event.key === "Enter" && !event.shiftKey) {
      event.preventDefault()
      event.currentTarget.form?.requestSubmit()
    }
  }

  const hasDebates = debates.length > 0

  return (
    <main className="chat-stage">
      <section className="chat-card" aria-label="Debate entre tres modelos">
        <header className="card-header">
          <a className="brand" href="#" aria-label="Morrow inicio">
            <span className="brand-mark"><Sparkles size={17} strokeWidth={1.8} /></span>
            <span>morrow<span className="brand-period">.</span></span>
          </a>
          <div className="model-status debate-status" aria-live="polite">
            <span className={`status-dot status-${isLoading ? "checking" : "online"}`} />
            {progress ? `${speakerName[progress.speaker]} · ronda ${progress.round} de 5` : "Debate moderado por DeepSeek"}
          </div>
          <button className="menu-button" type="button" title="Debate de cinco rondas" aria-label="Debate de cinco rondas"><Command size={16} strokeWidth={1.7} /></button>
        </header>

        <div className="participant-strip" aria-label="Participantes">
          {speakers.map((model) => {
            const isActive = activeSpeaker === model
            const expression = activeTurn?.modelo === model ? activeTurn.expresion : "idle"
            return (
              <div className={`participant participant-${model}${isActive ? " participant-active" : ""}`} key={model}>
                <BoopFace model={model} active={isActive} expression={expression} waiting={Boolean(isLoading && progress?.speaker === model)} size={62} />
                <div className="participant-name">
                  <strong>{speakerName[model]}</strong>
                  {model === "deepseek" && <span>Moderadora</span>}
                </div>
              </div>
            )
          })}
        </div>

        <div className={`conversation${hasDebates ? " conversation-active" : ""}`} ref={scrollRef} aria-live="polite">
          {!hasDebates ? (
            <div className="welcome-content">
              <p className="eyebrow">TRES PERSPECTIVAS, UNA PREGUNTA</p>
              <h1>Las ideas<br />se encuentran <span>en el diálogo.</span></h1>
              <p className="welcome-copy">DeepSeek modera; OpenAI y Mistral aportan perspectivas distintas. Elige la personalidad del debate y plantea tu pregunta.</p>
              <div className="suggestions" aria-label="Prueba un tema de debate">
                {suggestions.map((suggestion) => (
                  <button key={suggestion} className="suggestion-chip" type="button" onClick={() => void startDebate(suggestion)} disabled={isLoading}>{suggestion}</button>
                ))}
              </div>
            </div>
          ) : (
            <div className="debate-list">
              {debates.map((debate, debateIndex) => (
                <section className="debate-thread" key={`${debateIndex}-${debate.prompt}`}>
                  <div className="thread-heading">
                    <p className="thread-prompt">{debate.prompt}</p>
                    {debate.demo && <span className="demo-badge"><FlaskConical size={12} /> Prueba de expresiones</span>}
                  </div>
                  {debate.turns.map((turn, turnIndex) => {
                    const turnKey = `${debateIndex}:${turnIndex}`
                    const isActive = activeTurnKey === turnKey
                    return (
                      <article
                        className={`message message-assistant debate-message debate-${turn.modelo}${turn.final ? " debate-final" : ""}${isActive ? " debate-turn-active" : ""}`}
                        key={turnKey}
                        data-active={isActive}
                        onClick={() => setActiveTurnKey(turnKey)}
                      >
                        <span className={`message-avatar message-avatar-${turn.modelo}`} aria-hidden="true"><Sparkles size={14} /></span>
                        <div className="debate-bubble">
                          <div className="debate-meta">
                            <span className="turn-speaker">{speakerName[turn.modelo]}{turn.modelo === "deepseek" && <span className="moderator-label">Moderadora</span>}</span>
                            <span>{debate.demo ? `CATÁLOGO · ${turnIndex + 1} / 28` : turn.final ? "CONCLUSIÓN FINAL" : `RONDA ${turn.round} / 5`}</span>
                          </div>
                          <p>{turn.texto}</p>
                          <div className="turn-tags"><span>{PERSONALITIES[turn.personalidad].label}</span><span>{BOOPFACE_STATE_LABELS[turn.expresion]} · {turn.expresion}</span></div>
                        </div>
                      </article>
                    )
                  })}
                  {isLoading && progress && debateIndex === debates.length - 1 && (
                    <div className={`message message-assistant debate-message debate-${progress.speaker} debate-pending`}>
                      <span className={`message-avatar message-avatar-${progress.speaker}`} aria-hidden="true"><Sparkles size={14} /></span>
                      <p>{speakerName[progress.speaker]} está preparando su intervención…</p>
                    </div>
                  )}
                  {debate.error && <p className="chat-error" role="alert">{debate.error}</p>}
                </section>
              ))}
              {error && !debates[debates.length - 1]?.error && <p className="chat-error" role="alert">{error}</p>}
            </div>
          )}
        </div>

        <div className="turn-controls" aria-label="Recorrer intervenciones">
          <button type="button" className="turn-nav-button" onClick={() => selectTurn(activeIndex - 1)} disabled={activeIndex <= 0} aria-label="Intervención anterior"><ChevronLeft size={16} /> Anterior</button>
          <span aria-live="polite">{activeIndex >= 0 ? `Turno ${activeIndex + 1} de ${allTurns.length} · ${speakerName[activeTurn!.modelo]}` : "Selecciona una intervención"}</span>
          <button type="button" className="turn-nav-button" onClick={() => selectTurn(activeIndex + 1)} disabled={activeIndex < 0 || activeIndex >= allTurns.length - 1} aria-label="Intervención siguiente">Siguiente <ChevronRight size={16} /></button>
        </div>

        <form className="composer" onSubmit={handleSubmit}>
          <label className="personality-picker" htmlFor="personality">
            <span>Personalidad</span>
            <select id="personality" value={personality} onChange={(event) => setPersonality(event.target.value as DebatePersonality)} disabled={isLoading}>
              {Object.entries(PERSONALITIES).map(([value, option]) => <option key={value} value={value}>{option.label}</option>)}
            </select>
          </label>
          <label className="sr-only" htmlFor="message">Pregunta u opinión para el debate</label>
          <textarea id="message" rows={1} placeholder="Escribe una pregunta u opinión para los tres modelos…" value={draft} onChange={(event) => setDraft(event.target.value)} onKeyDown={handleKeyDown} disabled={isLoading} />
          <div className="composer-footer">
            <span className="composer-hint"><AudioLines size={15} strokeWidth={1.7} /> {isLoading ? "Debate en curso · 5 rondas" : "Intro para debatir · Mayús + Intro para nueva línea"}</span>
            <div className="composer-actions">
              <button className="demo-button" type="button" onClick={() => void startExpressionDemo()} disabled={isLoading}><FlaskConical size={14} /> Probar 28 estados</button>
              <button className="send-button" type="submit" aria-label="Iniciar debate" disabled={isLoading || !draft.trim()}>{isLoading ? <ArrowDown size={18} /> : <ArrowUp size={18} />}</button>
            </div>
          </div>
        </form>
        <p className="card-footnote">Cada participante interviene cinco veces. Los turnos de DeepSeek cierran cada ronda.</p>
      </section>
      <p className="stage-note"><span /> DEBATE · ESCUCHA · CONCLUSIÓN</p>
    </main>
  )
}