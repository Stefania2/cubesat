/**
 * Configuración del reconocimiento de manos.
 *
 * Ubicación de los recursos. Por omisión la app los sirve ella misma desde
 * `/assets/mediapipe/` (los prepara `scripts/preparar-mediapipe.mjs`): sin red
 * externa en tiempo de ejecución. Van bajo `/assets/` porque `vercel.json`
 * reescribe a `index.html` toda ruta que no empiece por `assets/`.
 *
 * Para servirlos desde otro lugar (una CDN propia, o jsDelivr en pruebas), se
 * define en el build la variable `VITE_MEDIAPIPE_BASE`, p. ej.
 *   VITE_MEDIAPIPE_BASE=https://mi-cdn.ejemplo/mediapipe
 * Esa carpeta debe contener `wasm/` (los cuatro archivos de
 * @mediapipe/tasks-vision 0.10.17) y `hand_landmarker.task`.
 */

const BASE = (import.meta.env.VITE_MEDIAPIPE_BASE as string | undefined)?.replace(/\/+$/, '') || '/assets/mediapipe'

export const RUTA_WASM = `${BASE}/wasm`
export const RUTA_MODELO = `${BASE}/hand_landmarker.task`

/** Frecuencia máxima de inferencia. 24 Hz deja margen al render 3D. */
export const HZ_INFERENCIA = 24

/** Resolución pedida a la cámara: de sobra para 21 puntos por mano. */
export const RESOLUCION_CAMARA = { ancho: 640, alto: 480 }

/** Umbrales del detector (los valores por omisión de MediaPipe son 0,5). */
export const CONFIANZA = {
  deteccion: 0.6,
  presencia: 0.5,
  seguimiento: 0.5,
}

export const MAX_MANOS = 2
