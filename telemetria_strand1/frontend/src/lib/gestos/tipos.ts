/**
 * Tipos del reconocimiento gestual.
 *
 * Coordenadas «de pantalla»: normalizadas a [0, 1] sobre la imagen de la cámara
 * YA EN ESPEJO (x crece hacia la derecha de la persona, y hacia abajo), que es
 * como se ve la vista previa. Las distancias se expresan en «alturas de
 * imagen» (la x se corrige por la proporción del vídeo), para que no dependan
 * de si la cámara entrega 4:3 o 16:9.
 *
 * Nada de esto es telemetría: describe las manos de quien usa la interfaz.
 */

export interface Punto2 {
  x: number
  y: number
}

/** Gesto de una mano, ya estabilizado (histéresis + confirmación temporal). */
export type GestoMano = 'ninguno' | 'abierta' | 'pinza' | 'puno'

/** Gesto global que se muestra en la interfaz y que usará la escena 3D. */
export type GestoPrincipal = 'ninguno' | 'abierta' | 'pinza' | 'dos_manos' | 'puno' | 'dos_punos'

/** Medidas crudas de una mano, útiles para calibrar los umbrales. */
export interface MedidasMano {
  /** Distancia punta del pulgar–punta del índice, en longitudes de palma. */
  pinza: number
  /** Dedos extendidos (índice, medio, anular, meñique; sin el pulgar). */
  dedos: number
  /** Longitud de la palma (muñeca–nudillo del medio), en alturas de imagen. */
  escala: number
}

export interface ManoClasificada {
  /** Identificador de seguimiento: estable mientras la mano siga a la vista. */
  id: number
  gesto: GestoMano
  /** Milisegundos que lleva en el gesto actual. */
  desdeMs: number
  /** Centro de la palma, suavizado (pantalla). */
  palma: Punto2
  /** Punto medio entre las puntas del pulgar y el índice, suavizado (pantalla). */
  pinza: Punto2
  medidas: MedidasMano
  /** false si este fotograma no la detectó pero sigue dentro del margen de gracia. */
  vista: boolean
}

export interface EstadoGestual {
  /** Marca de tiempo del fotograma (ms, performance.now). */
  t: number
  manos: ManoClasificada[]
  principal: GestoPrincipal
  principalDesdeMs: number
  /** Separación suavizada entre las dos palmas (alturas de imagen); null si no hay dos manos. */
  separacion: number | null
}

export const TEXTO_GESTO: Record<GestoPrincipal, string> = {
  ninguno: 'Ninguno',
  abierta: 'Mano abierta',
  pinza: 'Pinza',
  dos_manos: 'Dos manos abiertas',
  puno: 'Puño',
  dos_punos: 'Dos puños',
}
