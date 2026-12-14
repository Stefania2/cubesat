import { useEffect, useState } from 'react'
import { VIDEOS, type Video } from './datos'

/* Miniatura de los videos sin portada: un <video> oculto salta a un instante
   representativo y copia el fotograma a un canvas. No se crean archivos de
   imagen; si el navegador no lo permite (iOS sin interacción, ahorro de
   datos, error de red), la tarjeta se queda con su marcador pendiente. */

const ANCHO = 384
const ALTO = 216
const ESPERA_MS = 8000

const capturadas = new Map<string, string>()
let enCurso: Promise<void> | null = null
const oyentes = new Set<() => void>()

function evento(v: HTMLVideoElement, nombre: string) {
  return new Promise<void>((ok, mal) => {
    const corte = new AbortController()
    const t = window.setTimeout(() => (corte.abort(), mal(new Error(`sin ${nombre}`))), ESPERA_MS)
    const fin = (f: () => void) => () => (window.clearTimeout(t), corte.abort(), f())
    v.addEventListener(nombre, fin(ok), { signal: corte.signal })
    v.addEventListener('error', fin(() => mal(new Error('error'))), { signal: corte.signal })
  })
}

/** Un poco dentro del video: el primer fotograma suele ser negro. */
const instante = (v: Video) => Math.min(4, v.duration / 4)

async function capturar(video: Video) {
  const v = document.createElement('video')
  v.muted = true
  v.playsInline = true
  v.preload = 'auto'
  v.src = video.videoUrl
  const lienzo = document.createElement('canvas')
  lienzo.width = ANCHO
  lienzo.height = ALTO
  const ctx = lienzo.getContext('2d')
  if (!ctx) return
  try {
    await evento(v, 'loadeddata')
    v.currentTime = instante(video)
    await evento(v, 'seeked')
    ctx.drawImage(v, 0, 0, ANCHO, ALTO)
    const blob = await new Promise<Blob | null>((ok) => lienzo.toBlob(ok, 'image/jpeg', 0.75))
    if (!blob) return
    capturadas.set(video.id, URL.createObjectURL(blob))
    oyentes.forEach((f) => f())
  } catch {
    // Sin fotograma: queda el marcador pendiente.
  } finally {
    v.removeAttribute('src')
    v.load()
  }
}

function capturarPendientes() {
  const conexion = (navigator as Navigator & { connection?: { saveData?: boolean } }).connection
  if (conexion?.saveData) return Promise.resolve()
  enCurso ??= (async () => {
    for (const v of VIDEOS) if (!v.thumbnail && !capturadas.has(v.id)) await capturar(v)
  })()
  return enCurso
}

/** id del video → URL de su fotograma (solo para los que no tienen portada). */
export function useMiniaturas() {
  const [, setVersion] = useState(0)
  useEffect(() => {
    const avisar = () => setVersion((n) => n + 1)
    oyentes.add(avisar)
    const id = window.setTimeout(() => void capturarPendientes(), 600)
    return () => {
      oyentes.delete(avisar)
      window.clearTimeout(id)
    }
  }, [])
  return capturadas
}
