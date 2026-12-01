"use client"

import { useEffect, useRef, useState, type FormEvent, type KeyboardEvent } from "react"
import { ArrowUp, AudioLines, Command, Sparkles } from "lucide-react"

type Speaker = "deepseek" | "openai" | "mistral"
type DebateTurn = { speaker: Speaker; round: number; content: string; final: boolean }
type Debate = { prompt: string; turns: DebateTurn[]; error?: string }
type DebateEvent =
  | { type: "progress"; speaker: Speaker; round: number }
  | { type: "turn"; turn: DebateTurn }
  | { type: "error"; message: string }
  | { type: "done" }

const suggestions = [
  "Should voting be mandatory?",
  "Does social media strengthen democracy?",
  "How should governments balance security and freedom?",
]
const lineBreak = String.fromCharCode(10)

export default function OllamaChat() {
  const [debates, setDebates] = useState<Debate[]>([])
  const [draft, setDraft] = useState("")
  const [isLoading, setIsLoading] = useState(false)
  const [progress, setProgress] = useState<{ speaker: Speaker; round: number } | null>(null)
  const [error, setError] = useState("")
  const scrollRef = useRef<HTMLDivElement>(null)

  useEffect(() => {
    scrollRef.current?.scrollTo({ top: scrollRef.current.scrollHeight, behavior: "smooth" })
  }, [debates, isLoading, progress])

  async function startDebate(rawText: string) {
    const prompt = rawText.trim()
    if (!prompt || isLoading) return

    const debateIndex = debates.length
    setDebates((current) => [...current, { prompt, turns: [] }])
    setDraft("")
    setError("")
    setProgress({ speaker: "deepseek", round: 1 })
    setIsLoading(true)

    try {
      const response = await fetch("/api/debate", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ prompt }),
      })
      if (!response.ok) {
        const data = await response.json()
        throw new Error(data.error ?? "The debate could not be started.")
      }
      if (!response.body) throw new Error("The server did not return a debate stream.")

      const reader = response.body.getReader()
      const decoder = new TextDecoder()
      const separator = lineBreak + lineBreak
      let buffer = ""

      const handleBlock = (block: string) => {
        const dataLine = block.split(lineBreak).find((line) => line.startsWith("data: "))
        if (!dataLine) return
        const event = JSON.parse(dataLine.slice(6)) as DebateEvent
        if (event.type === "progress") {
          setProgress({ speaker: event.speaker, round: event.round })
        } else if (event.type === "turn") {
          setDebates((current) => current.map((debate, index) =>
            index === debateIndex ? { ...debate, turns: [...debate.turns, event.turn] } : debate,
          ))
        } else if (event.type === "error") {
          setError(event.message)
          setDebates((current) => current.map((debate, index) =>
            index === debateIndex ? { ...debate, error: event.message } : debate,
          ))
        } else if (event.type === "done") {
          setProgress(null)
        }
      }

      while (true) {
        const { value, done } = await reader.read()
        buffer += decoder.decode(value, { stream: !done }).replaceAll(String.fromCharCode(13), "")
        const blocks = buffer.split(separator)
        buffer = blocks.pop() ?? ""
        blocks.forEach(handleBlock)
        if (done) break
      }
      if (buffer.trim()) handleBlock(buffer)
    } catch (caught) {
      const message = caught instanceof Error ? caught.message : "The debate could not be completed."
      setError(message)
      setDebates((current) => current.map((debate, index) =>
        index === debateIndex ? { ...debate, error: message } : debate,
      ))
    } finally {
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
                      <p>{progress.speaker === "deepseek" ? "DeepSeek is thinking..." : progress.speaker === "openai" ? "OpenAI is thinking..." : "Mistral is thinking..."}</p>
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
