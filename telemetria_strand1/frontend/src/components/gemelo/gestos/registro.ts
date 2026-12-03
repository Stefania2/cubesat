/**
 * Registro de componentes manipulables del modelo 3D de STRaND-1.
 *
 * Qué es: el índice central que liga cada identificador de componente (los
 * mismos de `COMPONENTES` en `data/referenciaStrand1.ts`) con su **grupo de
 * interacción** de three.js, su transformación inicial y sus límites.
 *
 * Por qué existe un grupo de interacción aparte. En `Modelo3D.tsx` varias
 * piezas reescriben su transformación EN CADA FRAME para las animaciones
 * conceptuales (despliegue, vista explotada, giro). Si los gestos escribieran
 * sobre esos mismos nodos, la animación los pisaría en el frame siguiente. Por
 * eso cada pieza tiene tres niveles anidados, y cada nivel tiene un solo dueño:
 *
 *     presentación (animación conceptual, ya existía)
 *       └─ interacción (solo la escribe la manipulación gestual o manual)
 *            └─ geometría (no se mueve)
 *
 * Qué no es: estado de telemetría. Nada de lo que hay aquí sale de una lectura
 * ni vuelve a ella. Mover o girar una pieza es una transformación de
 * visualización: no es actitud medida, ni un estado de despliegue, ni un
 * comando al satélite (que no tiene canal de comandos).
 *
 * Unidades: las del modelo (1 = 10 cm). Los desplazamientos y sus límites se
 * expresan en el sistema de coordenadas del PADRE del grupo de interacción:
 *   - chasis, antenas, piezas de la pila: el sistema del satélite (Y = eje
 *     largo del 3U);
 *   - paneles: el sistema de la bisagra, que gira con el despliegue. Ahí +Z es
 *     siempre la normal del panel hacia fuera del cuerpo, plegado o desplegado.
 */

import { createContext, useContext, useEffect } from 'react'
import type { RefObject } from 'react'
import { Quaternion, Vector3 } from 'three'
import type { Object3D } from 'three'

/** Caja de desplazamiento permitido respecto a la posición inicial. */
export interface LimitesDesplazamiento {
  min: [number, number, number]
  max: [number, number, number]
}

export interface TransformacionInicial {
  posicion: Vector3
  rotacion: Quaternion
  escala: Vector3
}

export interface EntradaManipulable {
  id: string
  /** Grupo de interacción: el único nodo que la manipulación puede escribir. */
  objeto: Object3D
  inicial: TransformacionInicial
  limites: LimitesDesplazamiento
  seleccionable: boolean
}

/**
 * Límites de partida. Son valores de presentación, no restricciones físicas
 * documentadas: permiten sacar una pieza para verla sin perderla de vista.
 * Las piezas de la pila son internas por diseño; se les deja salir hacia los
 * costados (X/Z) y poco en Y, para que no se confunda su orden en la pila.
 */
const LIMITES_PILA: LimitesDesplazamiento = { min: [-1.6, -0.25, -1.6], max: [1.6, 0.25, 1.6] }

export const LIMITES: Record<string, LimitesDesplazamiento> = {
  chasis: { min: [-1.5, -1.5, -1.5], max: [1.5, 1.5, 1.5] },
  // Paneles: en el sistema de la bisagra. Z ≥ 0 = solo alejarse del cuerpo.
  panel_ala_a: { min: [-0.6, -0.6, 0], max: [0.6, 0.6, 0.8] },
  panel_ala_b: { min: [-0.6, -0.6, 0], max: [0.6, 0.6, 0.8] },
  // Antenas: en la cara trasera; Z ≤ 0 = solo hacia atrás, sin entrar en el cuerpo.
  antenas: { min: [-0.6, -0.6, -0.6], max: [0.6, 0.6, 0] },
  radio: LIMITES_PILA,
  obc: LIMITES_PILA,
  eps: LIMITES_PILA,
  cubesense: LIMITES_PILA,
  ruedas: LIMITES_PILA,
  gps: LIMITES_PILA,
  hpc: LIMITES_PILA,
  telefono: LIMITES_PILA,
  ppt: LIMITES_PILA,
  resistojet: LIMITES_PILA,
}

/** Los catorce componentes manipulables, en el orden de la interfaz. */
export const IDS_MANIPULABLES = Object.keys(LIMITES)

const SIN_LIMITES: LimitesDesplazamiento = { min: [0, 0, 0], max: [0, 0, 0] }

function copiarTransformacion(o: Object3D): TransformacionInicial {
  return { posicion: o.position.clone(), rotacion: o.quaternion.clone(), escala: o.scale.clone() }
}

function aplicarTransformacion(o: Object3D, t: TransformacionInicial) {
  o.position.copy(t.posicion)
  o.quaternion.copy(t.rotacion)
  o.scale.copy(t.escala)
}

/**
 * Un registro por instancia de `Modelo3D`. No es un global: dos lienzos en la
 * misma página no se pisarían.
 */
export class RegistroManipulables {
  private entradas = new Map<string, EntradaManipulable>()
  private oyentes = new Set<() => void>()
  private raiz: { objeto: Object3D; inicial: TransformacionInicial } | null = null

  /** Da de alta un grupo de interacción. Devuelve la función de baja. */
  registrar(id: string, objeto: Object3D, opciones: { seleccionable?: boolean } = {}): () => void {
    const entrada: EntradaManipulable = {
      id,
      objeto,
      inicial: copiarTransformacion(objeto),
      limites: LIMITES[id] ?? SIN_LIMITES,
      seleccionable: (opciones.seleccionable ?? true) && id in LIMITES,
    }
    // Marca para traducir un impacto de raycast (una malla cualquiera) al
    // componente que la contiene: se sube por los padres hasta encontrarla.
    objeto.userData.manipulable = id
    this.entradas.set(id, entrada)
    this.avisar()
    return () => {
      // Solo se da de baja si sigue siendo la misma entrada: en un remontaje la
      // nueva puede registrarse antes de que corra la limpieza de la vieja.
      if (this.entradas.get(id) !== entrada) return
      delete objeto.userData.manipulable
      this.entradas.delete(id)
      this.avisar()
    }
  }

  /** Grupo de interacción global (rotación de todo el satélite). */
  establecerRaiz(objeto: Object3D | null) {
    this.raiz = objeto ? { objeto, inicial: copiarTransformacion(objeto) } : null
  }

  obtenerRaiz(): Object3D | null {
    return this.raiz?.objeto ?? null
  }

  obtener(id: string): EntradaManipulable | undefined {
    return this.entradas.get(id)
  }

  /** IDs montados en este momento (en modo exterior la pila no existe). */
  ids(): string[] {
    return [...this.entradas.keys()]
  }

  lista(): EntradaManipulable[] {
    return [...this.entradas.values()]
  }

  /** Objetos que un raycast puede considerar: montados, visibles y seleccionables. */
  objetivos(): Object3D[] {
    return this.lista().filter((e) => e.seleccionable && e.objeto.visible).map((e) => e.objeto)
  }

  /** Componente registrado que contiene a `objeto`, subiendo por sus padres. */
  idDe(objeto: Object3D | null): string | null {
    for (let o = objeto; o; o = o.parent) {
      const id = o.userData.manipulable as string | undefined
      if (id && this.entradas.has(id)) return id
    }
    return null
  }

  /** ¿Alguna pieza o la rotación global se aparta de su transformación inicial? */
  manipulado(): boolean {
    const aparte = (o: Object3D, t: TransformacionInicial) =>
      o.position.distanceToSquared(t.posicion) > 1e-8 || o.quaternion.angleTo(t.rotacion) > 1e-4 ||
      o.scale.distanceToSquared(t.escala) > 1e-8
    if (this.raiz && aparte(this.raiz.objeto, this.raiz.inicial)) return true
    for (const e of this.entradas.values()) if (aparte(e.objeto, e.inicial)) return true
    return false
  }

  restablecer(id: string) {
    const e = this.entradas.get(id)
    if (e) aplicarTransformacion(e.objeto, e.inicial)
  }

  /** Devuelve todas las piezas y la rotación global a su transformación inicial. */
  restablecerTodo() {
    this.entradas.forEach((e) => aplicarTransformacion(e.objeto, e.inicial))
    if (this.raiz) aplicarTransformacion(this.raiz.objeto, this.raiz.inicial)
  }

  /** Aviso de altas y bajas (para la interfaz). Devuelve la función de baja. */
  suscribir(fn: () => void): () => void {
    this.oyentes.add(fn)
    return () => {
      this.oyentes.delete(fn)
    }
  }

  private avisar() {
    this.oyentes.forEach((fn) => fn())
  }
}

export const RegistroContexto = createContext<RegistroManipulables | null>(null)

/**
 * Registra el grupo de interacción `ref` con el identificador `id` mientras el
 * componente está montado. Sin registro en el contexto no hace nada, así que el
 * modelo sigue funcionando igual fuera de la experiencia gestual.
 */
export function useManipulable(id: string, ref: RefObject<Object3D | null>, seleccionable = true) {
  const registro = useContext(RegistroContexto)
  useEffect(() => {
    if (!registro || !ref.current) return
    return registro.registrar(id, ref.current, { seleccionable })
  }, [registro, id, ref, seleccionable])
}
