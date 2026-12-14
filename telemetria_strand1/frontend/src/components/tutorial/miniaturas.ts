import { useEffect, useState } from 'react'
import { TUTORIALES, type Tutorial } from './datos'

/* Miniaturas tomadas del propio video: un <video> oculto por archivo salta a
   cada capítulo y copia el fotograma a un canvas. No se crean archivos de
   imagen nuevos, y si el navegador no lo permite (iOS sin interacción, ahorro
   de datos, error de red) cada tarjeta se queda con la portada que ya existe
   o con su marcador de miniatura pendiente. */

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

/** Instante representativo del tramo: un poco después del corte, que suele
 *  caer en una transición. */
const instante = (t: Tutorial) => t.start + Math.min(2.5, t.duration / 3)

async function capturarArchivo(videoUrl: string, entradas: Tutorial[]) {
  const v = document.createElement('video')
  v.muted = true
  v.playsInline = true
  v.preload = 'auto'
  v.src = videoUrl
  const lienzo = document.createElement('canvas')
  lienzo.width = ANCHO
  lienzo.height = ALTO
  const ctx = lienzo.getContext('2d')
  if (!ctx) return
  try {
    await evento(v, 'loadeddata')
    for (const e of entradas) {
      if (capturadas.has(e.id)) continue
      v.currentTime = instante(e)
      await evento(v, 'seeked')
      ctx.drawImage(v, 0, 0, ANCHO, ALTO)
      const blob = await new Promise<Blob | null>((ok) => lienzo.toBlob(ok, 'image/jpeg', 0.72))
      if (!blob) continue
      capturadas.set(e.id, URL.createObjectURL(blob))
      oyentes.forEach((f) => f())
    }
  } catch {
    // Sin fotogramas: se quedan la portada o el marcador pendiente.
  } finally {
    v.removeAttribute('src')
    v.load()
  }
}

function capturarTodo() {
  const conexion = (navigator as Navigator & { connection?: { saveData?: boolean } }).connection
  if (conexion?.saveData) return Promise.resolve()
  enCurso ??= (async () => {
    const porArchivo = new Map<string, Tutorial[]>()
    for (const t of TUTORIALES) porArchivo.set(t.videoUrl, [...(porArchivo.get(t.videoUrl) ?? []), t])
    // Primero el archivo sin portada (el promocional), que es el que más lo necesita.
    const orden = [...porArchivo.entries()].sort(
      ([, a], [, b]) => Number(a[0].thumbnail !== null) - Number(b[0].thumbnail !== null),
    )
    for (const [url, entradas] of orden) await capturarArchivo(url, entradas)
  })()
  return enCurso
}

/** id del tutorial → URL de su fotograma (se va llenando). */
export function useMiniaturas() {
  const [, setVersion] = useState(0)
  useEffect(() => {
    const avisar = () => setVersion((n) => n + 1)
    oyentes.add(avisar)
    // Después de la carga de la página, para no competir con el reproductor.
    const id = window.setTimeout(() => void capturarTodo(), 1200)
    return () => {
      oyentes.delete(avisar)
      window.clearTimeout(id)
    }
  }, [])
  return capturadas
}
