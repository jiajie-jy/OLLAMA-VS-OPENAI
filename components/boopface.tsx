"use client"

import { useEffect, useRef } from "react"
import type { BoopFaceState } from "@/lib/boopface-states"

export type AvatarModel = "deepseek" | "openai" | "mistral"

const avatarStyle: Record<AvatarModel, { color: string; eyeColor: string; label: string }> = {
  deepseek: { color: "#d9d3bb", eyeColor: "#a56b3f", label: "DeepSeek · Moderadora" },
  openai: { color: "#c5ded1", eyeColor: "#397a67", label: "OpenAI" },
  mistral: { color: "#d6c9b8", eyeColor: "#bd6d46", label: "Mistral" },
}

type BoopFaceElement = HTMLElement & {
  play: (action: string) => unknown
  startWaiting: (options?: { variant?: string }) => unknown
}

export default function BoopFace({
  model,
  active,
  expression = "idle",
  waiting = false,
  size = 68, faceOnly = false,
}: {
  model: AvatarModel
  active: boolean
  expression?: BoopFaceState
  waiting?: boolean
  size?: number; faceOnly?: boolean
}) {
  const hostRef = useRef<HTMLDivElement>(null)
  const faceRef = useRef<BoopFaceElement | null>(null)
  const currentRef = useRef({ active, expression, waiting })
  currentRef.current = { active, expression, waiting }
  const style = avatarStyle[model]

  useEffect(() => {
    let cancelled = false
    void import("boopface/lite").then(() => {
      if (cancelled || !hostRef.current) return
      const face = document.createElement("boop-face") as BoopFaceElement
      face.setAttribute("size", String(size))
      face.setAttribute("view", "3d")
      face.setAttribute("color", style.color)
      face.setAttribute("eye-color", style.eyeColor)
      face.setAttribute("motion", window.matchMedia("(prefers-reduced-motion: reduce)").matches ? "reduce" : "auto")
      hostRef.current.replaceChildren(face)
      faceRef.current = face
      const current = currentRef.current
      if (current.active) {
        if (current.waiting) void face.startWaiting({ variant: "spin" })
        else void face.play(current.expression)
      }
    }).catch((error: unknown) => console.error("BoopFace no se pudo cargar", error))
    return () => {
      cancelled = true
      faceRef.current = null
    }
  }, [model, size, style.color, style.eyeColor])

  useEffect(() => {
    const face = faceRef.current
    if (!face || !active) return
    if (waiting) void face.startWaiting({ variant: "spin" })
    else void face.play(expression)
  }, [active, expression, waiting])

  return (
    <div className={`robot-figure robot-${model}${active ? " robot-active" : ""}${faceOnly ? " robot-face-only" : ""}`} style={{ "--robot-size": `${size}px` } as React.CSSProperties} aria-label={style.label} role="img">
      <span className="robot-antenna" aria-hidden="true"><i /></span>
      <span className="robot-ear robot-ear-left" aria-hidden="true" />
      <span className="robot-ear robot-ear-right" aria-hidden="true" />
      <div className="robot-head">
        <div ref={hostRef} className="boopface-host" aria-hidden="true" />
      </div>
      <span className="robot-neck" aria-hidden="true" />
      <div className="robot-body" aria-hidden="true"><span className="robot-chest-light" /><span className="robot-chest-dot" /></div>
    </div>
  )
}