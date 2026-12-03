/**
 * Prepara los recursos de MediaPipe Hand Landmarker que la app sirve ella misma
 * (sin depender de jsDelivr ni de Google en tiempo de ejecución).
 *
 * Corre solo antes de `npm run dev` y de `npm run build` (scripts predev y
 * prebuild), también en Vercel.
 *
 *  1. Copia el runtime WASM desde node_modules/@mediapipe/tasks-vision/wasm a
 *     public/assets/mediapipe/wasm/. Copiarlo en cada build garantiza que el
 *     WASM sea el de la versión instalada: si el JS y el WASM no coinciden,
 *     MediaPipe falla en tiempo de ejecución. Esa carpeta no se versiona.
 *  2. Comprueba que el modelo public/assets/mediapipe/hand_landmarker.task
 *     (sí versionado) existe y que su SHA-256 es el registrado aquí. Si no,
 *     el build falla: mejor un error claro ahora que un modelo ausente en
 *     producción.
 *
 * Origen del modelo (descargado el 2026-12-02, variante float16, versión 1):
 *   https://storage.googleapis.com/mediapipe-models/hand_landmarker/hand_landmarker/float16/1/hand_landmarker.task
 */

import { createHash } from 'node:crypto'
import { copyFileSync, existsSync, mkdirSync, readdirSync, readFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

const RAIZ = join(dirname(fileURLToPath(import.meta.url)), '..')
const ORIGEN_WASM = join(RAIZ, 'node_modules', '@mediapipe', 'tasks-vision', 'wasm')
const DESTINO = join(RAIZ, 'public', 'assets', 'mediapipe')
const MODELO = join(DESTINO, 'hand_landmarker.task')
const SHA256_MODELO = 'fbc2a30080c3c557093b5ddfc334698132eb341044ccee322ccf8bcf3607cde1'
const URL_MODELO =
  'https://storage.googleapis.com/mediapipe-models/hand_landmarker/hand_landmarker/float16/1/hand_landmarker.task'

function fallar(mensaje) {
  console.error(`[preparar-mediapipe] ${mensaje}`)
  process.exit(1)
}

if (!existsSync(ORIGEN_WASM)) fallar(`No existe ${ORIGEN_WASM}. ¿Falta npm install?`)
mkdirSync(join(DESTINO, 'wasm'), { recursive: true })
const archivos = readdirSync(ORIGEN_WASM)
for (const f of archivos) copyFileSync(join(ORIGEN_WASM, f), join(DESTINO, 'wasm', f))

if (!existsSync(MODELO)) {
  fallar(`Falta el modelo ${MODELO}.\nDescárgalo con:\n  curl -fL -o public/assets/mediapipe/hand_landmarker.task ${URL_MODELO}`)
}
const huella = createHash('sha256').update(readFileSync(MODELO)).digest('hex')
if (huella !== SHA256_MODELO) {
  fallar(`El SHA-256 del modelo no coincide.\n  esperado ${SHA256_MODELO}\n  obtenido ${huella}`)
}

console.log(`[preparar-mediapipe] ${archivos.length} archivos WASM copiados; modelo verificado (SHA-256 correcto).`)
