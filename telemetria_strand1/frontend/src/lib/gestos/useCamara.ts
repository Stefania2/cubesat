/**
 * Acceso a la cámara web.
 *
 * - La cámara solo se pide cuando el usuario pulsa «Activar» (nunca al montar).
 * - Al detener, al desmontar o si la pista termina (cámara desconectada o
 *   permiso revocado), se paran TODAS las pistas del MediaStream: el
 *   indicador de cámara del navegador se apaga.
 * - Si el usuario detiene mientras el navegador aún pregunta por el permiso,
 *   el flujo que llegue tarde se libera en cuanto llega.
 * - Solo vídeo; nunca se pide audio. El vídeo no sale del navegador.
 */

import { useCallback, useEffect, useRef, useState } from 'react'
import { RESOLUCION_CAMARA } from './config'

export type EstadoCamara = 'apagada' | 'solicitando' | 'activa' | 'error'

export interface ErrorCamara {
  tipo: 'permiso' | 'sin_camara' | 'ocupada' | 'inseguro' | 'desconectada' | 'otro'
  mensaje: string
}

function clasificar(e: unknown): ErrorCamara {
  const nombre = e instanceof DOMException || e instanceof Error ? e.name : ''
  switch (nombre) {
    case 'NotAllowedError':
    case 'PermissionDeniedError':
      return {
        tipo: 'permiso',
        mensaje: 'Permiso de cámara denegado. Habilítalo en la configuración del sitio del navegador y vuelve a intentarlo.',
      }
    case 'NotFoundError':
    case 'DevicesNotFoundError':
    case 'OverconstrainedError':
      return { tipo: 'sin_camara', mensaje: 'No se encontró ninguna cámara disponible en este equipo.' }
    case 'NotReadableError':
    case 'TrackStartError':
    case 'AbortError':
      return { tipo: 'ocupada', mensaje: 'La cámara está en uso por otra aplicación o no pudo iniciarse.' }
    case 'SecurityError':
      return { tipo: 'inseguro', mensaje: 'El navegador bloqueó la cámara por seguridad (se requiere HTTPS).' }
    default:
      return { tipo: 'otro', mensaje: `No se pudo iniciar la cámara${e instanceof Error ? `: ${e.message}` : '.'}` }
  }
}

export function useCamara() {
  const videoRef = useRef<HTMLVideoElement>(null)
  const flujo = useRef<MediaStream | null>(null)
  // Cada petición lleva un número; si cambia (detener, desmontar, nueva
  // petición), el resultado de la anterior se descarta y se libera.
  const pedido = useRef(0)
  const [estado, setEstado] = useState<EstadoCamara>('apagada')
  const [error, setError] = useState<ErrorCamara | null>(null)

  const liberar = useCallback(() => {
    flujo.current?.getTracks().forEach((t) => t.stop())
    flujo.current = null
    if (videoRef.current) videoRef.current.srcObject = null
  }, [])

  const detener = useCallback(() => {
    pedido.current++
    liberar()
    setError(null)
    setEstado('apagada')
  }, [liberar])

  const iniciar = useCallback(async () => {
    if (!window.isSecureContext || !navigator.mediaDevices?.getUserMedia) {
      setError({ tipo: 'inseguro', mensaje: 'La cámara solo está disponible en HTTPS o en localhost.' })
      setEstado('error')
      return
    }
    const n = ++pedido.current
    liberar()
    setError(null)
    setEstado('solicitando')
    try {
      const s = await navigator.mediaDevices.getUserMedia({
        audio: false,
        video: {
          facingMode: 'user',
          width: { ideal: RESOLUCION_CAMARA.ancho },
          height: { ideal: RESOLUCION_CAMARA.alto },
        },
      })
      if (n !== pedido.current) {
        s.getTracks().forEach((t) => t.stop())
        return
      }
      flujo.current = s
      s.getVideoTracks()[0]?.addEventListener('ended', () => {
        if (flujo.current !== s) return
        liberar()
        setError({ tipo: 'desconectada', mensaje: 'La cámara se desconectó o se revocó el permiso.' })
        setEstado('error')
      })
      const v = videoRef.current
      if (v) {
        v.srcObject = s
        await v.play()
      }
      if (n === pedido.current) setEstado('activa')
    } catch (e) {
      if (n !== pedido.current) return
      liberar()
      setError(clasificar(e))
      setEstado('error')
    }
  }, [liberar])

  useEffect(
    () => () => {
      pedido.current++
      liberar()
    },
    [liberar],
  )

  return { videoRef, estado, error, iniciar, detener }
}
