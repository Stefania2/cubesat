/**
 * Vista previa de la cámara con los 21 puntos de cada mano superpuestos.
 *
 * Vídeo y lienzo se muestran en espejo (como un espejo real: mover la mano a la
 * derecha la mueve a la derecha en pantalla). Los puntos se dibujan en las
 * coordenadas crudas de MediaPipe y el espejo lo aplica el CSS a ambos por
 * igual, así que quedan alineados sin transformar nada.
 *
 * El dibujo corre en su propio requestAnimationFrame y solo repinta cuando hay
 * un resultado nuevo: no pasa por el estado de React.
 *
 * Marcadores del gesto clasificado (sin texto, porque el lienzo va en espejo):
 *   - pinza: disco relleno entre pulgar e índice;
 *   - mano abierta: anillo en el centro de la palma;
 *   - puño: cuadrado en el centro de la palma.
 * El estado gestual viene en coordenadas de pantalla (ya en espejo); para
 * dibujarlo en el lienzo, que el CSS refleja, se deshace el espejo (1 − x).
 */

import { useEffect, useRef, useState } from 'react'
import type { RefObject } from 'react'
import type { HandLandmarkerResult } from '@mediapipe/tasks-vision'
import { CONEXIONES } from '../../../lib/gestos/manos'
import type { EstadoGestual } from '../../../lib/gestos/tipos'

const COLOR_MANO = ['#22d3ee', '#fbbf24'] as const

interface Props {
  videoRef: RefObject<HTMLVideoElement | null>
  resultadoRef: RefObject<HandLandmarkerResult | null>
  /** Estado gestual clasificado (opcional): añade los marcadores de gesto. */
  gestualRef?: RefObject<EstadoGestual | null>
  activa: boolean
  /** Texto que se muestra cuando no hay vídeo. */
  aviso: string
}

export function VistaCamara({ videoRef, resultadoRef, gestualRef, activa, aviso }: Props) {
  const lienzo = useRef<HTMLCanvasElement>(null)
  // Proporción real del vídeo: el contenedor la adopta para que vídeo y lienzo
  // coincidan aunque la cámara no entregue 4:3.
  const [proporcion, setProporcion] = useState('4 / 3')

  useEffect(() => {
    const v = videoRef.current
    if (!v) return
    const medir = () => {
      if (v.videoWidth && v.videoHeight) setProporcion(`${v.videoWidth} / ${v.videoHeight}`)
    }
    v.addEventListener('loadedmetadata', medir)
    v.addEventListener('resize', medir)
    return () => {
      v.removeEventListener('loadedmetadata', medir)
      v.removeEventListener('resize', medir)
    }
  }, [videoRef])

  useEffect(() => {
    const c = lienzo.current
    const ctx = c?.getContext('2d')
    if (!c || !ctx) return
    if (!activa) {
      ctx.clearRect(0, 0, c.width, c.height)
      return
    }
    let id = 0
    let ultimo: HandLandmarkerResult | null = null
    const dibujar = () => {
      id = requestAnimationFrame(dibujar)
      const r = resultadoRef.current
      const v = videoRef.current
      if (r === ultimo || !v) return
      ultimo = r
      if (c.width !== v.videoWidth || c.height !== v.videoHeight) {
        c.width = v.videoWidth || 640
        c.height = v.videoHeight || 480
      }
      ctx.clearRect(0, 0, c.width, c.height)
      if (!r) return
      const escala = c.width / 320
      r.landmarks.forEach((puntos, i) => {
        const color = COLOR_MANO[i % COLOR_MANO.length]
        ctx.strokeStyle = color
        ctx.lineWidth = 2 * escala
        ctx.beginPath()
        for (const [a, b] of CONEXIONES) {
          ctx.moveTo(puntos[a].x * c.width, puntos[a].y * c.height)
          ctx.lineTo(puntos[b].x * c.width, puntos[b].y * c.height)
        }
        ctx.stroke()
        ctx.fillStyle = '#e6f6fb'
        for (const p of puntos) {
          ctx.beginPath()
          ctx.arc(p.x * c.width, p.y * c.height, 2.2 * escala, 0, Math.PI * 2)
          ctx.fill()
        }
      })
      const g = gestualRef?.current
      if (!g) return
      for (const m of g.manos) {
        if (!m.vista) continue
        const enLienzo = (q: { x: number; y: number }) => [(1 - q.x) * c.width, q.y * c.height] as const
        ctx.lineWidth = 3 * escala
        if (m.gesto === 'pinza') {
          const [x, y] = enLienzo(m.pinza)
          ctx.fillStyle = 'rgba(34, 211, 238, 0.85)'
          ctx.beginPath()
          ctx.arc(x, y, 7 * escala, 0, Math.PI * 2)
          ctx.fill()
        } else if (m.gesto === 'abierta') {
          const [x, y] = enLienzo(m.palma)
          ctx.strokeStyle = 'rgba(52, 211, 153, 0.9)'
          ctx.beginPath()
          ctx.arc(x, y, 12 * escala, 0, Math.PI * 2)
          ctx.stroke()
        } else if (m.gesto === 'puno') {
          const [x, y] = enLienzo(m.palma)
          const l = 10 * escala
          ctx.strokeStyle = 'rgba(251, 191, 36, 0.9)'
          ctx.strokeRect(x - l, y - l, 2 * l, 2 * l)
        }
      }
    }
    dibujar()
    return () => {
      cancelAnimationFrame(id)
      ctx.clearRect(0, 0, c.width, c.height)
    }
  }, [activa, resultadoRef, gestualRef, videoRef])

  return (
    <div className="gd-camara" style={{ aspectRatio: proporcion }}>
      <video ref={videoRef} className="gd-camara-espejo" muted playsInline aria-label="Vista previa de la cámara" />
      <canvas ref={lienzo} className="gd-camara-espejo" aria-hidden="true" />
      {!activa && <div className="gd-camara-aviso">{aviso}</div>}
    </div>
  )
}
