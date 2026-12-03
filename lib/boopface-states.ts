export const BOOPFACE_STATES = ["idle","bored","waiting-spin","waiting-wrap","waiting-wave","input","affirm","success","failure","wary","inspect","observe","think","ponder","bow","angry","refuse","shake","surprise","love","wink","smug","bounce","smug-bounce","dizzy","random","sleep","wake"] as const
export type BoopFaceState = (typeof BOOPFACE_STATES)[number]
export type DebatePersonality = "analitica"|"esceptica"|"pragmatica"|"creativa"|"empatica"|"estratega"|"pedagogica"|"conciliadora"
export const PERSONALITIES:Record<DebatePersonality,{label:string;description:string;instruction:string}> = {
  analitica:{label:"Analítica",description:"Divide el problema y hace explícitos sus supuestos.",instruction:"Divide el problema en partes y explica los supuestos de tu argumento."},
  esceptica:{label:"Escéptica",description:"Pide evidencias, cuestiona afirmaciones y busca contraejemplos.",instruction:"Cuestiona las afirmaciones, pide evidencias y busca contraejemplos concretos."},
  pragmatica:{label:"Pragmática",description:"Propone soluciones aplicables y explica cómo llevarlas a la práctica.",instruction:"Propón soluciones aplicables y explica pasos concretos para llevarlas a la práctica."},
  creativa:{label:"Creativa",description:"Explora alternativas poco habituales e ilustra con ejemplos.",instruction:"Explora alternativas poco habituales e ilústralas con ejemplos claros."},
  empatica:{label:"Empática",description:"Examina cómo afectaría cada decisión a las personas implicadas.",instruction:"Examina cómo afectaría cada decisión a las personas implicadas."},
  estratega:{label:"Estratega",description:"Compara consecuencias a corto y largo plazo y establece prioridades.",instruction:"Compara consecuencias a corto y largo plazo y establece prioridades."},
  pedagogica:{label:"Pedagógica",description:"Explica con ejemplos sencillos y preguntas que ayudan a entender.",instruction:"Explica las ideas con ejemplos sencillos y preguntas que ayuden a entender."},
  conciliadora:{label:"Conciliadora",description:"Busca puntos en común y propone acuerdos entre posturas distintas.",instruction:"Busca puntos en común sin ocultar desacuerdos y propone acuerdos realistas."}
}
export const BOOPFACE_STATE_LABELS:Record<BoopFaceState,string>={idle:"Reposo",bored:"Aburrido","waiting-spin":"Espera · giro","waiting-wrap":"Espera · vuelta","waiting-wave":"Espera · ola",input:"Escribiendo",affirm:"Asentir",success:"Éxito",failure:"Fallo",wary:"Recelo",inspect:"Examinar",observe:"Observar",think:"Pensar",ponder:"Cavilar",bow:"Reverencia",angry:"Enfado",refuse:"Negar",shake:"Apartar la vista",surprise:"Sorpresa",love:"Amor",wink:"Guiño",smug:"Presumido",bounce:"Rebote","smug-bounce":"Rebote presumido",dizzy:"Mareo",random:"Azar",sleep:"Dormir",wake:"Despertar"}
export function isBoopFaceState(value:unknown):value is BoopFaceState{return typeof value==="string"&&(BOOPFACE_STATES as readonly string[]).includes(value)}
