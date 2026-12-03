/**
 * Clasificador de gestos a partir de los 21 puntos de cada mano.
 *
 * Gestos por mano:
 *   - pinza:   punta del pulgar junto a la punta del índice (y el índice NO
 *              enroscado, para no confundir un puño con una pinza);
 *   - abierta: al menos 4 dedos extendidos (sin contar el pulgar);
 *   - puño:    ningún dedo extendido;
 *   - ninguno: cualquier otra postura.
 * Gesto principal (uno por fotograma): si alguna hace pinza → «pinza» (la
 * selección tiene prioridad); dos manos abiertas → «dos_manos»; dos puños →
 * «dos_punos»; si no, abierta o puño de la mano visible.
 *
 * Contra el parpadeo hay tres capas:
 *   1. Histéresis de umbrales: se entra en pinza por debajo de `pinzaEntra` y
 *      se sale por encima de `pinzaSale` (lo mismo para cada dedo extendido).
 *      Un valor que ronda un umbral no hace alternar el estado.
 *   2. Confirmación temporal: un gesto nuevo debe mantenerse `confirmarMs`
 *      antes de aceptarse. Soltar una pinza pide más tiempo que entrar, para
 *      que un arrastre no se corte por un fotograma ruidoso.
 *   3. Gracia: una mano que deja de detectarse se conserva `graciaMs` con su
 *      último estado antes de darla por perdida.
 * Las posiciones (palma, punto de pinza, separación) pasan por un filtro One
 * Euro (ver suavizado.ts).
 *
 * Todas las medidas son relativas a la longitud de la palma, así que no
 * dependen de lo lejos que esté la mano de la cámara.
 *
 * Los umbrales por omisión salen de las proporciones típicas de la mano
 * (falange proximal ≈ 0,45, media ≈ 0,27 y distal ≈ 0,2 longitudes de palma).
 * DEBEN CALIBRARSE con manos reales: el panel muestra las medidas en vivo.
 */

import type { NormalizedLandmark } from '@mediapipe/tasks-vision'
import { PUNTO } from './manos.ts'
import { FiltroUnEuro, UN_EURO_POR_OMISION } from './suavizado.ts'
import type { ParametrosUnEuro } from './suavizado.ts'
import type { EstadoGestual, GestoMano, GestoPrincipal, ManoClasificada, MedidasMano, Punto2 } from './tipos.ts'

export interface ParametrosClasificador {
  /** Entra en pinza si pulgar–índice < este valor (longitudes de palma). */
  pinzaEntra: number
  /** Sale de la pinza si pulgar–índice > este valor. */
  pinzaSale: number
  /** En pinza, el índice debe tener d(muñeca, punta)/d(muñeca, PIP) mayor que esto. */
  indiceMinimoPinza: number
  /** Un dedo pasa a extendido si d(muñeca, punta)/d(muñeca, PIP) > este valor… */
  dedoEntra: number
  /** …y deja de estarlo si baja de este. */
  dedoSale: number
  /** Tiempo que un gesto nuevo debe mantenerse para aceptarlo (ms). */
  confirmarMs: Record<GestoMano, number>
  /** Tiempo extra para SOLTAR una pinza (ms). */
  soltarPinzaMs: number
  /** Margen durante el que se conserva una mano no detectada (ms). */
  graciaMs: number
  /** Distancia máxima (alturas de imagen) para asociar una detección a una mano previa. */
  distanciaAsociacion: number
  suavizado: ParametrosUnEuro
}

export const PARAMETROS_POR_OMISION: ParametrosClasificador = {
  pinzaEntra: 0.25,
  pinzaSale: 0.4,
  indiceMinimoPinza: 0.85,
  dedoEntra: 1.2,
  dedoSale: 1.1,
  confirmarMs: { ninguno: 150, abierta: 120, pinza: 60, puno: 250 },
  soltarPinzaMs: 150,
  graciaMs: 200,
  distanciaAsociacion: 0.3,
  suavizado: UN_EURO_POR_OMISION,
}

const DEDOS = [
  [PUNTO.INDICE_PIP, PUNTO.INDICE_PUNTA],
  [PUNTO.MEDIO_PIP, PUNTO.MEDIO_PUNTA],
  [PUNTO.ANULAR_PIP, PUNTO.ANULAR_PUNTA],
  [PUNTO.MENIQUE_PIP, PUNTO.MENIQUE_PUNTA],
] as const

const PUNTOS_PALMA = [PUNTO.MUNECA, PUNTO.INDICE_MCP, PUNTO.MEDIO_MCP, PUNTO.ANULAR_MCP, PUNTO.MENIQUE_MCP]

interface Pista {
  id: number
  ultimaVista: number
  // Histéresis
  pinzaActiva: boolean
  dedosExtendidos: boolean[]
  // Confirmación temporal
  gesto: GestoMano
  gestoDesde: number
  candidato: GestoMano
  candidatoDesde: number
  // Suavizado
  filtroPalma: FiltroUnEuro
  filtroPinza: FiltroUnEuro
  palma: Punto2
  pinza: Punto2
  medidas: MedidasMano
}

interface Deteccion {
  palma: Punto2
  pinza: Punto2
  medidas: MedidasMano
  razonPinza: number
  razonIndice: number
  razonesDedos: number[]
}

export class ClasificadorGestos {
  private pistas: Pista[] = []
  private siguienteId = 1
  private principal: GestoPrincipal = 'ninguno'
  private principalDesde = 0
  private filtroSeparacion: FiltroUnEuro
  readonly p: ParametrosClasificador

  constructor(parametros: Partial<ParametrosClasificador> = {}) {
    this.p = { ...PARAMETROS_POR_OMISION, ...parametros }
    this.filtroSeparacion = new FiltroUnEuro(this.p.suavizado)
  }

  /** Cambia el suavizado en caliente (control de la interfaz, fase 6). */
  ajustarSuavizado(s: ParametrosUnEuro) {
    this.p.suavizado = s
    this.filtroSeparacion.parametros = s
    for (const pista of this.pistas) {
      pista.filtroPalma.parametros = s
      pista.filtroPinza.parametros = s
    }
  }

  reiniciar() {
    this.pistas = []
    this.principal = 'ninguno'
    this.principalDesde = 0
    this.filtroSeparacion.reiniciar()
  }

  /**
   * Procesa un fotograma.
   * @param manos   `HandLandmarkerResult.landmarks` (coordenadas crudas, sin espejo)
   * @param t       marca de tiempo en ms (la misma que se pasó a MediaPipe)
   * @param aspecto ancho/alto del vídeo
   */
  actualizar(manos: NormalizedLandmark[][], t: number, aspecto: number): EstadoGestual {
    const detecciones = manos.filter((m) => m.length >= 21).map((m) => medir(m, aspecto))
    this.asociar(detecciones, t)

    // Olvidar las manos que llevan más de la gracia sin verse.
    this.pistas = this.pistas.filter((p) => t - p.ultimaVista <= this.p.graciaMs)

    const salida: ManoClasificada[] = this.pistas.map((p) => ({
      id: p.id,
      gesto: p.gesto,
      desdeMs: t - p.gestoDesde,
      palma: { ...p.palma },
      pinza: { ...p.pinza },
      medidas: { ...p.medidas },
      vista: p.ultimaVista === t,
    }))

    const principal = gestoPrincipal(salida)
    if (principal !== this.principal) {
      this.principal = principal
      this.principalDesde = t
    }

    let separacion: number | null = null
    if (salida.length === 2) {
      const [a, b] = salida
      const bruta = Math.hypot((a.palma.x - b.palma.x) * aspecto, a.palma.y - b.palma.y)
      separacion = this.filtroSeparacion.filtrar1(bruta, t)
    } else {
      this.filtroSeparacion.reiniciar()
    }

    return { t, manos: salida, principal, principalDesdeMs: t - this.principalDesde, separacion }
  }

  /** Asocia detecciones a pistas por cercanía de la palma (voraz, la pareja más cercana primero). */
  private asociar(detecciones: Deteccion[], t: number) {
    const pares: { i: number; j: number; d: number }[] = []
    detecciones.forEach((det, i) =>
      this.pistas.forEach((pista, j) => {
        const d = Math.hypot(det.palma.x - pista.palma.x, det.palma.y - pista.palma.y)
        if (d <= this.p.distanciaAsociacion) pares.push({ i, j, d })
      }),
    )
    pares.sort((a, b) => a.d - b.d)
    const detUsada = new Set<number>()
    const pistaUsada = new Set<number>()
    for (const { i, j } of pares) {
      if (detUsada.has(i) || pistaUsada.has(j)) continue
      detUsada.add(i)
      pistaUsada.add(j)
      this.actualizarPista(this.pistas[j], detecciones[i], t)
    }
    detecciones.forEach((det, i) => {
      if (!detUsada.has(i)) this.pistas.push(this.nuevaPista(det, t))
    })
  }

  private nuevaPista(det: Deteccion, t: number): Pista {
    const pista: Pista = {
      id: this.siguienteId++,
      ultimaVista: t,
      pinzaActiva: false,
      dedosExtendidos: [false, false, false, false],
      gesto: 'ninguno',
      gestoDesde: t,
      candidato: 'ninguno',
      candidatoDesde: t,
      filtroPalma: new FiltroUnEuro(this.p.suavizado),
      filtroPinza: new FiltroUnEuro(this.p.suavizado),
      palma: det.palma,
      pinza: det.pinza,
      medidas: det.medidas,
    }
    this.actualizarPista(pista, det, t)
    return pista
  }

  private actualizarPista(pista: Pista, det: Deteccion, t: number) {
    const p = this.p
    pista.ultimaVista = t
    pista.medidas = det.medidas

    // 1. Histéresis de umbrales.
    if (!pista.pinzaActiva && det.razonPinza < p.pinzaEntra) pista.pinzaActiva = true
    else if (pista.pinzaActiva && det.razonPinza > p.pinzaSale) pista.pinzaActiva = false
    pista.dedosExtendidos = pista.dedosExtendidos.map((ext, k) =>
      ext ? det.razonesDedos[k] >= p.dedoSale : det.razonesDedos[k] > p.dedoEntra,
    )
    const dedos = pista.dedosExtendidos.filter(Boolean).length
    pista.medidas = { ...det.medidas, dedos }

    // 2. Gesto candidato y confirmación temporal.
    const candidato: GestoMano =
      pista.pinzaActiva && det.razonIndice > p.indiceMinimoPinza ? 'pinza'
        : dedos >= 4 ? 'abierta'
          : dedos === 0 ? 'puno'
            : 'ninguno'
    if (candidato !== pista.candidato) {
      pista.candidato = candidato
      pista.candidatoDesde = t
    }
    if (pista.candidato !== pista.gesto) {
      const espera = p.confirmarMs[pista.candidato] + (pista.gesto === 'pinza' ? p.soltarPinzaMs : 0)
      if (t - pista.candidatoDesde >= espera) {
        pista.gesto = pista.candidato
        pista.gestoDesde = t
      }
    }

    // 3. Suavizado de posiciones.
    const [px, py] = pista.filtroPalma.filtrar([det.palma.x, det.palma.y], t)
    const [qx, qy] = pista.filtroPinza.filtrar([det.pinza.x, det.pinza.y], t)
    pista.palma = { x: px, y: py }
    pista.pinza = { x: qx, y: qy }
  }
}

/** Gesto principal de un fotograma. */
export function gestoPrincipal(manos: ManoClasificada[]): GestoPrincipal {
  if (manos.length === 0) return 'ninguno'
  if (manos.some((m) => m.gesto === 'pinza')) return 'pinza'
  if (manos.length === 2 && manos.every((m) => m.gesto === 'abierta')) return 'dos_manos'
  if (manos.length === 2 && manos.every((m) => m.gesto === 'puno')) return 'dos_punos'
  if (manos.length === 1) {
    const g = manos[0].gesto
    return g === 'abierta' || g === 'puno' ? g : 'ninguno'
  }
  // Dos manos sin acuerdo: solo cuenta un puño si la otra no hace nada (dos
  // puños ya se trataron arriba).
  if (manos.some((m) => m.gesto === 'puno') && manos.every((m) => m.gesto === 'puno' || m.gesto === 'ninguno'))
    return 'puno'
  return 'ninguno'
}

/** Medidas de una mano. Pasa a coordenadas de pantalla (espejo) y corrige la proporción. */
export function medir(m: NormalizedLandmark[], aspecto: number): Deteccion {
  // Distancia en alturas de imagen (la x se escala por la proporción).
  const d = (a: number, b: number) => Math.hypot((m[a].x - m[b].x) * aspecto, m[a].y - m[b].y)
  const escala = Math.max(d(PUNTO.MUNECA, PUNTO.MEDIO_MCP), 1e-6)

  const razonPinza = d(PUNTO.PULGAR_PUNTA, PUNTO.INDICE_PUNTA) / escala
  const razon = (pip: number, punta: number) =>
    d(PUNTO.MUNECA, punta) / Math.max(d(PUNTO.MUNECA, pip), 1e-6)
  const razonesDedos = DEDOS.map(([pip, punta]) => razon(pip, punta))

  const espejo = (i: number): Punto2 => ({ x: 1 - m[i].x, y: m[i].y })
  const palma = PUNTOS_PALMA.map(espejo).reduce((s, q) => ({ x: s.x + q.x / 5, y: s.y + q.y / 5 }), { x: 0, y: 0 })
  const a = espejo(PUNTO.PULGAR_PUNTA)
  const b = espejo(PUNTO.INDICE_PUNTA)

  return {
    palma,
    pinza: { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 },
    medidas: { pinza: razonPinza, dedos: razonesDedos.filter((r) => r > 1).length, escala },
    razonPinza,
    razonIndice: razonesDedos[0],
    razonesDedos,
  }
}
