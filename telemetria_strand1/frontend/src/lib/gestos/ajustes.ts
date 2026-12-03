/**
 * Ajustes de la interacción gestual, editables en el panel y guardados en
 * localStorage (solo preferencias de presentación de este navegador).
 */

import type { ParametrosUnEuro } from './suavizado.ts'

export interface AjustesGestuales {
  /** Multiplicador de rotación y de zoom (1 = media imagen de recorrido ≈ 90°). */
  sensibilidad: number
  /** 0 = respuesta inmediata, 1 = muy suave. Afecta al filtro del clasificador y a la aplicación sobre la escena. */
  suavizado: number
  rotar: boolean
  /** Rotación alrededor del eje vertical de la pantalla (mover la mano a los lados). */
  ejeHorizontal: boolean
  /** Rotación alrededor del eje horizontal de la pantalla (mover la mano arriba y abajo). */
  ejeVertical: boolean
  mover: boolean
  zoom: boolean
  /** Restablecer manteniendo el puño cerrado `PUNO_REINICIO_MS`. */
  reinicioConPuno: boolean
  /** Alternar la vista explotada con dos puños mantenidos `DOS_PUNOS_MS`. */
  vistaConPunos: boolean
}

export const AJUSTES_POR_OMISION: AjustesGestuales = {
  sensibilidad: 1,
  suavizado: 0.5,
  rotar: true,
  ejeHorizontal: true,
  ejeVertical: true,
  mover: true,
  zoom: true,
  reinicioConPuno: true,
  vistaConPunos: true,
}

export const SENSIBILIDAD_MIN = 0.25
export const SENSIBILIDAD_MAX = 3

/**
 * Fracción de la imagen de la cámara que se descarta en cada borde al
 * proyectarla sobre el lienzo: la zona central (80 %) cubre el lienzo entero,
 * para llegar a las esquinas sin sacar la mano del encuadre.
 */
export const MARGEN_CAMARA = 0.1

/** Velocidad angular máxima aplicada al modelo (rad/s). */
export const VEL_MAX_ROTACION = 4

/** Tiempo con el puño cerrado para restablecer (además de su confirmación). */
export const PUNO_REINICIO_MS = 1500

/** Tiempo con los dos puños cerrados para alternar la vista explotada. */
export const DOS_PUNOS_MS = 800

/** Una pinza solo selecciona hasta que se mantiene este tiempo; después arrastra. */
export const ARMAR_ARRASTRE_MS = 150

/** Un estado gestual más viejo que esto se ignora (la cámara se paró o se congeló). */
export const ESTADO_CADUCA_MS = 400

/**
 * Suavizado → parámetros del filtro One Euro del clasificador. El punto medio
 * (0,5) da los valores elegidos en suavizado.ts (minCorte 0,8; beta 3); los
 * extremos van de 2 Hz (respuesta viva, más temblor) a 0,3 Hz (muy estable).
 */
export function suavizadoAUnEuro(suavizado: number): ParametrosUnEuro {
  const s = Math.min(Math.max(suavizado, 0), 1)
  const minCorte = s <= 0.5 ? 2 + (0.8 - 2) * (s / 0.5) : 0.8 + (0.3 - 0.8) * ((s - 0.5) / 0.5)
  return { minCorte, beta: 3, corteDerivada: 1 }
}

const CLAVE = 'strand1.gestos.ajustes'

/** Lee los ajustes guardados; ignora valores ausentes o de tipo incorrecto. */
export function cargarAjustes(): AjustesGestuales {
  const a = { ...AJUSTES_POR_OMISION }
  try {
    const guardado = JSON.parse(localStorage.getItem(CLAVE) ?? '{}') as Record<string, unknown>
    for (const k of Object.keys(a) as (keyof AjustesGestuales)[]) {
      if (typeof guardado[k] === typeof a[k]) (a as Record<string, unknown>)[k] = guardado[k]
    }
    a.sensibilidad = Math.min(Math.max(a.sensibilidad, SENSIBILIDAD_MIN), SENSIBILIDAD_MAX)
    a.suavizado = Math.min(Math.max(a.suavizado, 0), 1)
  } catch {
    // Almacenamiento no disponible o corrupto: valores por omisión.
  }
  return a
}

export function guardarAjustes(a: AjustesGestuales) {
  try {
    localStorage.setItem(CLAVE, JSON.stringify(a))
  } catch {
    // Modo privado o cuota llena: los ajustes solo duran la sesión.
  }
}

/** Constante de amortiguación (1/s) para MathUtils.damp a partir del suavizado. */
export function amortiguacion(suavizado: number): number {
  const s = Math.min(Math.max(suavizado, 0), 1)
  return 30 + (5 - 30) * s
}
