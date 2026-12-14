import datosTutorial from '../../data/tutorial.json'

/* Catálogo del centro audiovisual: una entrada por video.

   ── Cómo agregar un video tutorial ───────────────────────────────────────
   1. Copia el .mp4 (H.264) a public/tutorial/. Si tienes portada (.jpg) o
      subtítulos (.vtt), van a la misma carpeta.
   2. Añade un objeto a VIDEOS, abajo, con su categoría y su `order` (la
      posición en la lista de reproducción; el 1 es el que se abre primero).
   3. Los campos que todavía no tengas van en null y la página los muestra
      como pendientes: sin portada se usa un fotograma del propio video, sin
      descripción se toma la narración de los subtítulos o se marca pendiente.
   4. `capitulos` es opcional: si el video tiene varios, la barra de progreso
      se divide por capítulos y aparece la lista de capítulos bajo el video.
   Las categorías sin videos se muestran vacías hasta que se agreguen. */

export const CATEGORIAS = [
  'Todos',
  'Introducción',
  'Arquitectura del sistema',
  'Telemetría',
  'Comunicaciones RF',
  'GNU Radio',
  'Simulación BPSK',
  'Análisis y validación',
] as const

export type Categoria = Exclude<(typeof CATEGORIAS)[number], 'Todos'>
export type Filtro = (typeof CATEGORIAS)[number]

export type Capitulo = { numero: number; titulo: string; inicio: number; fin: number }

export type Video = {
  id: string
  title: string
  /** null → se toma de los subtítulos, o queda pendiente si no hay. */
  description: string | null
  category: Categoria
  /** Categorías adicionales por las que también aparece al filtrar. */
  tags: Categoria[]
  /** Portada; null → pendiente (se usa un fotograma del video). */
  thumbnail: string | null
  videoUrl: string
  /** Subtítulos WebVTT en español, o null. */
  subtitulos: string | null
  /** Duración nominal en segundos (la real se lee del archivo al cargar). */
  duration: number
  /** Altura del video en píxeles (calidad), medida en el archivo. */
  alto_px: number
  /** Fecha en que se publicó en la plataforma (AAAA-MM-DD), o null. */
  publicado: string | null
  /** Posición en la lista de reproducción. */
  order: number
  capitulos: Capitulo[]
  /** Sección de la plataforma de la que trata, si es una sola. */
  modulo: { nombre: string; ruta: string | null } | null
}

/** Convierte la lista {titulo, inicio_s} de un JSON de capítulos. */
function capitulosDe(lista: { titulo: string; inicio_s: number }[], duracion: number): Capitulo[] {
  return lista.map((c, i) => ({
    numero: i + 1,
    titulo: c.titulo,
    inicio: c.inicio_s,
    fin: i + 1 < lista.length ? lista[i + 1].inicio_s : duracion,
  }))
}

const VIDEOS_SIN_ORDEN: Video[] = [
  {
    id: 'promo',
    title: 'STRaND-1 · Video promocional',
    description: null,
    category: 'Introducción',
    tags: [],
    thumbnail: null,
    videoUrl: '/tutorial/strand1-promo-1080p.mp4',
    subtitulos: null,
    duration: 64.2,
    alto_px: 1080,
    publicado: '2026-12-14',
    order: 1,
    capitulos: [],
    modulo: null,
  },
  {
    id: 'tutorial',
    title: 'Cómo usar la plataforma STRaND-1',
    description: null,
    category: 'Introducción',
    tags: [],
    thumbnail: '/tutorial/tutorial-strand1.jpg',
    videoUrl: '/tutorial/tutorial-strand1.mp4',
    subtitulos: '/tutorial/tutorial-strand1.vtt',
    duration: 287.95, // medida en el MP4 (tutorial.json redondea a 288)
    alto_px: 720,
    publicado: '2026-12-10',
    order: 2,
    capitulos: capitulosDe(datosTutorial.capitulos, datosTutorial.duracion_s),
    modulo: null,
  },
]

export const VIDEOS = [...VIDEOS_SIN_ORDEN].sort((a, b) => a.order - b.order)

export const coincide = (v: Video, filtro: Filtro) =>
  filtro === 'Todos' || v.category === filtro || v.tags.includes(filtro)

export const capituloEn = (v: Video, s: number) =>
  v.capitulos.find((c) => s >= c.inicio && s < c.fin) ?? v.capitulos.at(-1)

/** Identificador técnico de transmisión: VT-01, VT-02… */
export const codigo = (v: Video) => `VT-${String(v.order).padStart(2, '0')}`

export function mmss(s: number) {
  const m = Math.floor(s / 60)
  return `${m}:${String(Math.floor(s % 60)).padStart(2, '0')}`
}

export function fechaLarga(iso: string) {
  return new Date(`${iso}T12:00:00`).toLocaleDateString('es-CO', {
    day: 'numeric',
    month: 'short',
    year: 'numeric',
  })
}
