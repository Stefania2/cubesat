import { useEffect, useState } from 'react'
import { VIDEOS, type Video } from './datos'

/* Descripción de los videos que no la tienen escrita: la narración de su
   arranque, tomada de los subtítulos (el primer capítulo, o los primeros
   15 s si no hay capítulos). Así no se inventa texto. */

type Cue = { inicio: number; texto: string }

function segundos(marca: string) {
  const [h, m, s] = marca.trim().split(':')
  return s === undefined ? Number(h) * 60 + Number(m) : Number(h) * 3600 + Number(m) * 60 + Number(s)
}

export function parsearVtt(vtt: string): Cue[] {
  const cues: Cue[] = []
  for (const bloque of vtt.replace(/\r/g, '').split(/\n\n+/)) {
    const lineas = bloque.split('\n')
    const i = lineas.findIndex((l) => l.includes('-->'))
    if (i < 0) continue
    const texto = lineas.slice(i + 1).join(' ').replace(/<[^>]+>/g, '').trim()
    if (texto) cues.push({ inicio: segundos(lineas[i].split('-->')[0]), texto })
  }
  return cues
}

const cache = new Map<string, Promise<string | null>>()

function descripcionDe(v: Video) {
  if (!v.subtitulos) return Promise.resolve(null)
  let p = cache.get(v.id)
  if (!p) {
    // El 0,5 s de margen: la narración arranca un instante después del corte.
    const hasta = (v.capitulos[0]?.fin ?? 15) - 0.5
    p = fetch(v.subtitulos)
      .then((r) => (r.ok ? r.text() : Promise.reject(new Error(String(r.status)))))
      .then((t) => parsearVtt(t).filter((c) => c.inicio < hasta).map((c) => c.texto).join(' ') || null)
      .catch(() => {
        cache.delete(v.id)
        return null
      })
    cache.set(v.id, p)
  }
  return p
}

/** id del video → descripción tomada de los subtítulos (si no tiene una escrita). */
export function useDescripciones() {
  const [desc, setDesc] = useState<Record<string, string>>({})
  useEffect(() => {
    let vivo = true
    for (const v of VIDEOS) {
      if (v.description) continue
      void descripcionDe(v).then((d) => vivo && d && setDesc((prev) => ({ ...prev, [v.id]: d })))
    }
    return () => {
      vivo = false
    }
  }, [])
  return desc
}
