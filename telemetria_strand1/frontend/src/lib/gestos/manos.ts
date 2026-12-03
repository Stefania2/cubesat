/**
 * Topología de la mano de MediaPipe: 21 puntos por mano, coordenadas
 * normalizadas a la imagen (x, y en [0, 1]; z relativa a la muñeca).
 *
 * Se define aquí en lugar de importar `HandLandmarker.HAND_CONNECTIONS` para no
 * arrastrar el paquete de MediaPipe al chunk de la interfaz: ese paquete solo se
 * descarga al activar la cámara.
 */

export const PUNTO = {
  MUNECA: 0,
  PULGAR_CMC: 1, PULGAR_MCP: 2, PULGAR_IP: 3, PULGAR_PUNTA: 4,
  INDICE_MCP: 5, INDICE_PIP: 6, INDICE_DIP: 7, INDICE_PUNTA: 8,
  MEDIO_MCP: 9, MEDIO_PIP: 10, MEDIO_DIP: 11, MEDIO_PUNTA: 12,
  ANULAR_MCP: 13, ANULAR_PIP: 14, ANULAR_DIP: 15, ANULAR_PUNTA: 16,
  MENIQUE_MCP: 17, MENIQUE_PIP: 18, MENIQUE_DIP: 19, MENIQUE_PUNTA: 20,
} as const

/** Segmentos del esqueleto de la mano (pares de índices). */
export const CONEXIONES: readonly (readonly [number, number])[] = [
  // Pulgar
  [0, 1], [1, 2], [2, 3], [3, 4],
  // Índice
  [0, 5], [5, 6], [6, 7], [7, 8],
  // Medio
  [9, 10], [10, 11], [11, 12],
  // Anular
  [13, 14], [14, 15], [15, 16],
  // Meñique
  [0, 17], [17, 18], [18, 19], [19, 20],
  // Palma
  [5, 9], [9, 13], [13, 17],
]
