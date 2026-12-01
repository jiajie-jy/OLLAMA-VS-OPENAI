"use client"

import { useEffect, useRef, useState, type FormEvent, type KeyboardEvent } from "react"
import { ArrowUp, AudioLines, Command, Sparkles } from "lucide-react"
import { streamReply, type ReplyProvider } from "@/lib/stream-reply"

type Speaker = "deepseek" | "openai" | "mistral"
type DebateTurn = { speaker: Speaker; round: number; content: string; final: boolean }
type Debate = { prompt: string; turns: DebateTurn[]; error?: string }
const suggestions = [
  "Should voting be mandatory?",
  "Does social media strengthen democracy?",
  "How should governments balance security and freedom?",
]
export default function OllamaChat() {
  const [debates, setDebates] = useState<Debate[]>([])
  const [draft, setDraft] = useState("")
  const [isLoading, setIsLoading] = useState(false)
  const [progress, setProgress] = useState<{ speaker: Speaker; round: number; content: string } | null>(null)
  const [error, setError] = useState("")
  const scrollRef = useRef<HTMLDivElement>(null)
  const abortRef = useRef<AbortController | null>(null)

  useEffect(() => {
    scrollRef.current?.scrollTo({ top: scrollRef.current.scrollHeight, behavior: "smooth" })
  }, [debates, isLoading, progress])

  useEffect(() => () => abortRef.current?.abort(), [])

  async function startDebate(rawText: string) {
    const prompt = rawText.trim()
    if (!prompt || isLoading) return

    const debateIndex = debates.length
    setDebates((current) => [...current, { prompt, turns: [] }])
    setDraft("")
    setError("")
    const abortController = new AbortController()
    abortRef.current = abortController
    setProgress({ speaker: "deepseek", round: 1, content: "" })
    setIsLoading(true)

    try {
      const transcript: DebateTurn[] = []
      for (let round = 1; round <= 5; round += 1) {
        for (const speaker of ["deepseek", "openai", "mistral"] as const) {
          if (abortController.signal.aborted) return
          setProgress({ speaker, round, content: "" })

          const transcriptText = transcript
            .map((turn) => `${turn.speaker === "deepseek" ? "DeepSeek" : turn.speaker === "openai" ? "OpenAI historian" : "Mistral Irene Montero analyst"} (round ${turn.round}): ${turn.content}`)
            .join("\n\n")
          const debateInstructions = [
            "You are taking part in a structured debate about the user's question or opinion.",
            "The other debaters have different specialties. Engage with their actual points, not a caricature.",
            "Use concise, civil arguments. Add a new reason or evidence-based consideration each turn, avoid repetition, acknowledge valid points, and do not invent facts or sources.",
            `This is round ${round} of 5. You will speak exactly once in this round.`,
            round === 5
              ? "This is your fifth and final response. Summarize your considered position, the strongest point from the other debaters, and where you agree or disagree. Clearly label it FINAL CONCLUSION. Do not ask a question or invite another reply."
              : "Respond to the latest points in the transcript and leave room for the other debaters to answer.",
            `The user's question or opinion:\n${prompt}`,
            transcriptText ? `Debate transcript so far:\n${transcriptText}` : "This is the opening round; state your position and main reasons.",
          ].join("\n\n")

          const provider: ReplyProvider = speaker === "deepseek" ? "ollama" : speaker
          let content = ""
          for await (const chunk of streamReply(provider, [{ role: "user", content: debateInstructions }], abortController.signal)) {
            content += chunk
            setProgress({ speaker, round, content })
          }
          if (!content.trim()) throw new Error(`${speaker} devolvió una respuesta vacía.`)

          const turn: DebateTurn = { speaker, round, content: content.trim(), final: round === 5 }
          transcript.push(turn)
          setDebates((current) => current.map((debate, index) =>
            index === debateIndex ? { ...debate, turns: [...debate.turns, turn] } : debate,
          ))
        }
      }
    } catch (caught) {
      const message = caught instanceof Error ? caught.message : "The debate could not be completed."
      setError(message)
      setDebates((current) => current.map((debate, index) =>
        index === debateIndex ? { ...debate, error: message } : debate,
      ))
    } finally {
      if (abortRef.current === abortController) abortRef.current = null
      setProgress(null)
      setIsLoading(false)
    }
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
  const currentDebateIndex = debates.length - 1

  return (
    <main className="chat-stage">
      <section className="chat-card" aria-label="Three-model debate">
        <header className="card-header">
          <a className="brand" href="#" aria-label="Morrow home">
            <span className="brand-mark"><Sparkles size={17} strokeWidth={1.8} /></span>
            <span>morrow<span className="brand-period">.</span></span>
          </a>
          <div className="model-status debate-status">
            <span className={`status-dot status-${isLoading ? "checking" : "online"}`} />
            {progress
              ? `${progress.speaker === "deepseek" ? "DeepSeek" : progress.speaker === "openai" ? "OpenAI" : "Mistral"} - round ${progress.round} of 5`
              : "DeepSeek + OpenAI + Mistral debate"}
          </div>
          <button className="menu-button" type="button" aria-label="Debate format: five turns each"><Command size={16} strokeWidth={1.7} /></button>
        </header>

        <div className={`conversation${hasDebates ? " conversation-active" : ""}`} ref={scrollRef} aria-live="polite">
          {!hasDebates ? (
            <>
              <div className="welcome-orb" aria-hidden="true">
                <div className="orb-core"><Sparkles size={25} strokeWidth={1.45} /></div>
                <span className="orb-spark orb-spark-one" />
                <span className="orb-spark orb-spark-two" />
              </div>
              <p className="eyebrow">THREE PERSPECTIVES, ONE QUESTION</p>
              <h1>Let ideas<br />meet <span>in the middle.</span></h1>
              <p className="welcome-copy">DeepSeek, OpenAI and Mistral will take turns exploring<br className="desktop-break" /> your question, then each give a final conclusion.</p>
              <div className="suggestions" aria-label="Try a debate topic">
                {suggestions.map((suggestion) => (
                  <button key={suggestion} className="suggestion-chip" type="button" onClick={() => void startDebate(suggestion)} disabled={isLoading}>
                    {suggestion}<span aria-hidden="true">?</span>
                  </button>
                ))}
              </div>
            </>
          ) : (
            <div className="debate-list">
              {debates.map((debate, debateIndex) => (
                <section className="debate-thread" key={`${debateIndex}-${debate.prompt}`}>
                  <article className="message message-user debate-question"><p>{debate.prompt}</p></article>
                  {debate.turns.map((turn, index) => (
                    <article className={`message message-assistant debate-message debate-${turn.speaker}${turn.final ? " debate-final" : ""}`} key={`${debateIndex}-${index}`}>
                      <span className="message-avatar"><Sparkles size={14} /></span>
                      <div className="debate-bubble">
                        <div className="debate-meta">
                          <span>{turn.speaker === "deepseek" ? "DeepSeek - Political analyst" : turn.speaker === "openai" ? "OpenAI - Nazi history historian" : "Mistral - Irene Montero analyst"}</span>
                          <span>{turn.final ? "FINAL CONCLUSION" : `ROUND ${turn.round} / 5`}</span>
                        </div>
                        <p>{turn.content}</p>
                      </div>
                    </article>
                  ))}
                  {isLoading && debateIndex === currentDebateIndex && progress && (
                    <div className="message message-assistant debate-message debate-pending">
                      <span className="message-avatar"><Sparkles size={14} /></span>
                      <p>{progress.content || (progress.speaker === "deepseek" ? "DeepSeek is thinking..." : progress.speaker === "openai" ? "OpenAI is thinking..." : "Mistral is thinking...")}</p>
                    </div>
                  )}
                  {debate.error && <p className="chat-error" role="alert">{debate.error}</p>}
                </section>
              ))}
              {error && !debates[currentDebateIndex]?.error && <p className="chat-error" role="alert">{error}</p>}
            </div>
          )}
        </div>

        <form className="composer" onSubmit={handleSubmit}>
          <label className="sr-only" htmlFor="message">Your question or opinion for the debate</label>
          <textarea id="message" rows={1} placeholder="Enter a question or opinion for all three models..." value={draft} onChange={(event) => setDraft(event.target.value)} onKeyDown={handleKeyDown} disabled={isLoading} />
          <div className="composer-footer">
            <span className="composer-hint"><AudioLines size={15} strokeWidth={1.7} /> {isLoading ? "Debate in progress - 5 rounds each" : "Enter to debate - Shift + Enter for a new line"}</span>
            <button className="send-button" type="submit" aria-label="Start debate" disabled={isLoading || !draft.trim()}><ArrowUp size={18} strokeWidth={2} /></button>
          </div>
        </form>
        <p className="card-footnote">Each debater speaks five times. Round five is the final conclusion.</p>
      </section>
      <p className="stage-note"><span /> MADE FOR THE MOMENTS BETWEEN</p>
    </main>
  )
}
