export const BOOPFACE_STATES = [
  "idle", "bored", "waiting-spin", "waiting-wrap", "waiting-wave", "input", "affirm", "success",
  "failure", "wary", "inspect", "observe", "think", "ponder", "bow", "angry", "refuse", "shake",
  "surprise", "love", "wink", "smug", "bounce", "smug-bounce", "dizzy", "random", "sleep", "wake",
] as const

export type BoopFaceState = (typeof BOOPFACE_STATES)[number]
export type DebatePersonality = "analitica" | "esceptica" | "conciliadora"

export const PERSONALITIES: Record<DebatePersonality, { label: string; instruction: string }> = {
  analitica: {
    label: "Analítica",
    instruction: "Argumenta con equilibrio y rigor. Separa hechos, inferencias y valores; sopesa consecuencias y reconoce límites de la evidencia.",
  },
  esceptica: {
    label: "Escéptica",
    instruction: "Examina supuestos, causalidad y calidad de la evidencia. Formula objeciones concretas sin caer en cinismo; cambia de postura si aparece evidencia convincente.",
  },
  conciliadora: {
    label: "Conciliadora",
    instruction: "Busca puntos de acuerdo sin ocultar desacuerdos. Reconoce las preocupaciones válidas de los demás y propone síntesis o compromisos realistas.",
  },
}

export const BOOPFACE_STATE_LABELS: Record<BoopFaceState, string> = {
  idle: "Reposo", bored: "Aburrido", "waiting-spin": "Espera · giro", "waiting-wrap": "Espera · vuelta",
  "waiting-wave": "Espera · ola", input: "Escribiendo", affirm: "Asentir", success: "Éxito", failure: "Fallo",
  wary: "Recelo", inspect: "Examinar", observe: "Observar", think: "Pensar", ponder: "Cavilar", bow: "Reverencia",
  angry: "Enfado", refuse: "Negar", shake: "Apartar la vista", surprise: "Sorpresa", love: "Amor", wink: "Guiño",
  smug: "Presumido", bounce: "Rebote", "smug-bounce": "Rebote presumido", dizzy: "Mareo", random: "Azar",
  sleep: "Dormir", wake: "Despertar",
}

export function isBoopFaceState(value: unknown): value is BoopFaceState {
  return typeof value === "string" && (BOOPFACE_STATES as readonly string[]).includes(value)
}