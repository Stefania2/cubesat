import { useEffect, useState } from 'react'
import { FUENTES, TUTORIALES, fin } from './datos'

/* Las descripciones de los capítulos son la propia narración: el texto de los
   subtítulos que cae dentro de cada tramo. Así no hay un segundo texto que
   mantener ni nada escrito a mano que pueda contradecir al video. */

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

let cache: Promise<Record<string, string>> | null = null

function cargar() {
  const url = FUENTES.tutorial.subtitulos
  if (!url) return Promise.resolve({})
  cache ??= fetch(url)
    .then((r) => (r.ok ? r.text() : Promise.reject(new Error(String(r.status)))))
    .then((vtt) => {
      const cues = parsearVtt(vtt)
      const out: Record<string, string> = {}
      for (const t of TUTORIALES) {
        if (t.fuente !== 'tutorial') continue
        // Un cue pertenece al capítulo en que empieza (con 0,5 s de margen,
        // porque la narración arranca un instante después del corte).
        const texto = cues
          .filter((c) => c.inicio >= t.start - 0.5 && c.inicio < fin(t) - 0.5)
          .map((c) => c.texto)
          .join(' ')
        if (texto) out[t.id] = texto
      }
      return out
    })
    .catch(() => {
      cache = null
      return {}
    })
  return cache
}

/** id del tutorial → descripción tomada de los subtítulos. */
export function useDescripciones() {
  const [desc, setDesc] = useState<Record<string, string>>({})
  useEffect(() => {
    let vivo = true
    void cargar().then((d) => vivo && setDesc(d))
    return () => {
      vivo = false
    }
  }, [])
  return desc
}
