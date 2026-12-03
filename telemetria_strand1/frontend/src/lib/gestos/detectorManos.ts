/**
 * Carga de MediaPipe Hand Landmarker.
 *
 * El paquete (~130 kB de JS más ~9,5 MB de WASM y 7,8 MB de modelo) se pide con
 * `import()` dinámico solo cuando el usuario activa la cámara: quien no usa el
 * control gestual no descarga nada de esto.
 *
 * Elección del delegado. Con GPU real se intenta primero GPU (WebGL) y, si
 * falla, CPU. Pero si el WebGL del navegador es por SOFTWARE (SwiftShader,
 * llvmpipe: equipos sin aceleración o con ella desactivada), el delegado «GPU»
 * es mucho más lento que el CPU —medido en Chrome headless con SwiftShader:
 * 817 ms por inferencia con GPU frente a 112 ms con CPU—, así que se va
 * directo a CPU. El delegado usado se informa para mostrarlo en la UI.
 */

import type { HandLandmarker } from '@mediapipe/tasks-vision'
import { CONFIANZA, MAX_MANOS, RUTA_MODELO, RUTA_WASM } from './config'

export type Delegado = 'GPU' | 'CPU'

export interface DetectorCargado {
  detector: HandLandmarker
  delegado: Delegado
}

/** Error de carga con un mensaje legible para la interfaz. */
export class ErrorCargaDetector extends Error {
  constructor(mensaje: string, readonly causa?: unknown) {
    super(mensaje)
    this.name = 'ErrorCargaDetector'
  }
}

export async function cargarDetectorManos(): Promise<DetectorCargado> {
  let vision: typeof import('@mediapipe/tasks-vision')
  try {
    vision = await import('@mediapipe/tasks-vision')
  } catch (e) {
    throw new ErrorCargaDetector('No se pudo descargar el código de MediaPipe. Revisa la conexión.', e)
  }

  let fileset: Awaited<ReturnType<typeof vision.FilesetResolver.forVisionTasks>>
  try {
    fileset = await vision.FilesetResolver.forVisionTasks(RUTA_WASM)
  } catch (e) {
    throw new ErrorCargaDetector(`No se pudo cargar el runtime WASM desde ${RUTA_WASM}.`, e)
  }

  const crear = (delegado: Delegado) =>
    vision.HandLandmarker.createFromOptions(fileset, {
      baseOptions: { modelAssetPath: RUTA_MODELO, delegate: delegado },
      runningMode: 'VIDEO',
      numHands: MAX_MANOS,
      minHandDetectionConfidence: CONFIANZA.deteccion,
      minHandPresenceConfidence: CONFIANZA.presencia,
      minTrackingConfidence: CONFIANZA.seguimiento,
    })

  const orden: Delegado[] = webglPorSoftware() ? ['CPU'] : ['GPU', 'CPU']
  const errores: Partial<Record<Delegado, unknown>> = {}
  for (const delegado of orden) {
    try {
      return { detector: await crear(delegado), delegado }
    } catch (e) {
      errores[delegado] = e
    }
  }
  throw new ErrorCargaDetector(`No se pudo crear el detector de manos (modelo en ${RUTA_MODELO}).`, errores)
}

/**
 * ¿El WebGL disponible es una implementación por software? Sin WebGL, también
 * cuenta como tal (el delegado GPU no tendría con qué correr).
 */
function webglPorSoftware(): boolean {
  try {
    const gl = document.createElement('canvas').getContext('webgl')
    if (!gl) return true
    const info = gl.getExtension('WEBGL_debug_renderer_info')
    const renderer = String(info ? gl.getParameter(info.UNMASKED_RENDERER_WEBGL) : gl.getParameter(gl.RENDERER))
    gl.getExtension('WEBGL_lose_context')?.loseContext()
    return /swiftshader|llvmpipe|softpipe|software|basic render/i.test(renderer)
  } catch {
    return false
  }
}
