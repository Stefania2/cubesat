/**
 * Conversión de gestos a transformaciones de la escena: funciones puras, sin
 * React ni estado, para poder probarlas aparte (pruebas/mapeo.test.ts).
 *
 * Convenciones:
 *   - Pantalla: [0, 1], x a la derecha, y hacia abajo (estado gestual).
 *   - NDC de three.js: [−1, 1], x a la derecha, y hacia ARRIBA.
 */

import { MathUtils, Quaternion, Vector3 } from 'three'
import type { Punto2 } from './tipos.ts'

/** Proyecta un punto de la cámara web sobre el lienzo, descartando un margen. */
export function pantallaANdc(p: Punto2, margen: number): { x: number; y: number } {
  const util = 1 - 2 * margen
  const u = MathUtils.clamp((p.x - margen) / util, 0, 1)
  const v = MathUtils.clamp((p.y - margen) / util, 0, 1)
  return { x: u * 2 - 1, y: -(v * 2 - 1) }
}

const EJE_Y = new Vector3(0, 1, 0)

/**
 * Orientación objetivo para la rotación con la mano abierta («embrague»: al
 * abrir la mano se toma la orientación y la posición de referencia; desplazar
 * la palma gira el modelo respecto a ellas).
 *
 * - Desplazamiento horizontal → giro alrededor del eje vertical (Y del padre).
 *   Mano a la derecha → la cara frontal se va a la derecha.
 * - Desplazamiento vertical → giro alrededor del eje derecho de la cámara.
 *   Mano hacia abajo → la parte superior viene hacia quien mira.
 * Recorrer media imagen con sensibilidad 1 gira π/2.
 *
 * @param ejeDerecha eje derecho de la cámara expresado en el sistema del padre
 */
export function rotacionObjetivo(
  inicio: Quaternion,
  desplazamiento: Punto2,
  sensibilidad: number,
  ejes: { horizontal: boolean; vertical: boolean },
  ejeDerecha: Vector3,
): Quaternion {
  const k = Math.PI * sensibilidad
  const guinada = ejes.horizontal ? desplazamiento.x * k : 0
  const cabeceo = ejes.vertical ? desplazamiento.y * k : 0
  const qGuinada = new Quaternion().setFromAxisAngle(EJE_Y, guinada)
  const qCabeceo = new Quaternion().setFromAxisAngle(ejeDerecha.clone().normalize(), cabeceo)
  return qGuinada.multiply(qCabeceo).multiply(inicio)
}

/**
 * Distancia de cámara para el zoom con dos manos: separar las manos acerca
 * (la distancia se divide por el cociente de separaciones), juntarlas aleja.
 */
export function distanciaZoom(
  distanciaInicial: number,
  separacionInicial: number,
  separacion: number,
  sensibilidad: number,
  minimo: number,
  maximo: number,
): number {
  if (separacionInicial <= 0 || separacion <= 0) return MathUtils.clamp(distanciaInicial, minimo, maximo)
  const factor = Math.pow(separacionInicial / separacion, sensibilidad)
  return MathUtils.clamp(distanciaInicial * factor, minimo, maximo)
}

/** Recorta un desplazamiento a la caja de límites de la pieza. */
export function limitarDesplazamiento(
  d: Vector3,
  limites: { min: [number, number, number]; max: [number, number, number] },
): Vector3 {
  return new Vector3(
    MathUtils.clamp(d.x, limites.min[0], limites.max[0]),
    MathUtils.clamp(d.y, limites.min[1], limites.max[1]),
    MathUtils.clamp(d.z, limites.min[2], limites.max[2]),
  )
}
