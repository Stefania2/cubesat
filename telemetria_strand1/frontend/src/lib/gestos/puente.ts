/**
 * Puente entre el panel gestual (fuera del lienzo) y la escena 3D (dentro).
 *
 * El panel escribe `estado.current` a cada inferencia; la escena lo lee en
 * `useFrame`. Nada de esto pasa por el estado de React salvo `accion`, que
 * cambia pocas veces y se publica deduplicada para la interfaz.
 *
 * Es estado de INTERACCIÓN, no de telemetría: describe qué hace quien usa la
 * interfaz, no el satélite.
 */

import { AJUSTES_POR_OMISION } from './ajustes'
import type { AjustesGestuales } from './ajustes'
import type { EstadoGestual } from './tipos'

export type ModoAccion = 'inactivo' | 'libre' | 'rotando' | 'seleccion' | 'arrastrando' | 'zoom' | 'reinicio' | 'vista'

export interface AccionGestual {
  modo: ModoAccion
  /** Componente señalado, seleccionado o arrastrado (según el modo). */
  objetivo: string | null
  /** Progreso del gesto mantenido (puño o dos puños), 0–1 (en pasos de 0,1). */
  progreso: number
}

export const ACCION_INACTIVA: AccionGestual = { modo: 'inactivo', objetivo: null, progreso: 0 }

export class PuenteGestual {
  readonly estado: { current: EstadoGestual | null } = { current: null }
  ajustes: AjustesGestuales = { ...AJUSTES_POR_OMISION }
  private actual: AccionGestual = ACCION_INACTIVA
  private oyentes = new Set<() => void>()
  private alReiniciarFn: (() => void) | null = null
  private alAlternarVistaFn: (() => void) | null = null

  get accion(): AccionGestual {
    return this.actual
  }

  /** Publica la acción en curso; solo avisa si cambió. */
  publicar(a: AccionGestual) {
    const progreso = Math.round(a.progreso * 10) / 10
    const p = this.actual
    if (p.modo === a.modo && p.objetivo === a.objetivo && p.progreso === progreso) return
    this.actual = { ...a, progreso }
    this.oyentes.forEach((fn) => fn())
  }

  /** Para useSyncExternalStore. */
  suscribir = (fn: () => void) => {
    this.oyentes.add(fn)
    return () => {
      this.oyentes.delete(fn)
    }
  }

  instantanea = () => this.actual

  /** Quien posee la escena registra aquí cómo restablecer. Devuelve la baja. */
  alReiniciar(fn: () => void): () => void {
    this.alReiniciarFn = fn
    return () => {
      if (this.alReiniciarFn === fn) this.alReiniciarFn = null
    }
  }

  reiniciar() {
    this.alReiniciarFn?.()
  }

  /** Quien posee el modo de vista registra cómo alternar la explotada. Devuelve la baja. */
  alAlternarVista(fn: () => void): () => void {
    this.alAlternarVistaFn = fn
    return () => {
      if (this.alAlternarVistaFn === fn) this.alAlternarVistaFn = null
    }
  }

  alternarVista() {
    this.alAlternarVistaFn?.()
  }
}
