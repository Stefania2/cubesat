import datosTutorial from '../../data/tutorial.json'

/* Catálogo del centro audiovisual. Solo usa los recursos que existen en
   public/tutorial/: no hay más archivos de video que estos dos.

   - El video tutorial es un único archivo con 18 capítulos (tutorial.json, que
     se generó junto con el video y sus subtítulos, así que los tiempos son los
     reales). Cada capítulo se presenta como una entrada del catálogo que apunta
     a un tramo del mismo archivo.
   - El video promocional es un archivo aparte, sin capítulos ni subtítulos.

   Campos pendientes: el video promocional no tiene miniatura, descripción ni
   subtítulos propios (thumbnail y description en null). La miniatura se toma
   de un fotograma del propio video en el navegador; la descripción se muestra
   como pendiente. Las descripciones de los capítulos salen de los subtítulos
   (vtt.ts), no se escriben a mano. */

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

export type FuenteVideo = {
  id: 'tutorial' | 'promo'
  videoUrl: string
  /** Subtítulos WebVTT, o null si el video no los tiene. */
  subtitulos: string | null
  /** Portada en JPG, o null si no existe (pendiente). */
  portada: string | null
  duracion_s: number
  /** Resolución del archivo (medida en su cabecera MP4). */
  alto_px: number
  /** Fecha en que el video se añadió a la plataforma (historial de git). */
  publicado: string
  codigo: string
}

export const FUENTES: Record<FuenteVideo['id'], FuenteVideo> = {
  tutorial: {
    id: 'tutorial',
    videoUrl: '/tutorial/tutorial-strand1.mp4',
    subtitulos: '/tutorial/tutorial-strand1.vtt',
    portada: '/tutorial/tutorial-strand1.jpg',
    duracion_s: datosTutorial.duracion_s,
    alto_px: 720,
    publicado: '2026-12-10',
    codigo: 'TUT',
  },
  promo: {
    id: 'promo',
    videoUrl: '/tutorial/strand1-promo-1080p.mp4',
    subtitulos: null,
    portada: null,
    duracion_s: 64.2,
    alto_px: 1080,
    publicado: '2026-12-14',
    codigo: 'PRM',
  },
}

export type Tutorial = {
  id: string
  title: string
  /** null → se completa desde los subtítulos o queda como pendiente. */
  description: string | null
  category: Categoria
  /** Categorías adicionales por las que también aparece al filtrar. */
  tags: Categoria[]
  /** null → miniatura pendiente (se usa un fotograma del video). */
  thumbnail: string | null
  videoUrl: string
  fuente: FuenteVideo['id']
  /** Inicio y duración del tramo dentro del archivo, en segundos. */
  start: number
  duration: number
  /** Número de capítulo dentro de su video. */
  chapter: number
  /** Posición en la lista de reproducción. */
  order: number
  /** Sección de la plataforma que explica, si corresponde a una. */
  modulo: { nombre: string; ruta: string | null }
}

type Clasificacion = { category: Categoria; tags?: Categoria[]; modulo: Tutorial['modulo'] }

/* Clasificación de cada capítulo según lo que narra (ver los subtítulos), por
   título. Un capítulo nuevo sin clasificar cae en Introducción. */
const CLASIFICACION: Record<string, Clasificacion> = {
  'Bienvenida': { category: 'Introducción', modulo: { nombre: 'Plataforma', ruta: null } },
  'El menú principal': { category: 'Introducción', modulo: { nombre: 'Navegación', ruta: null } },
  'La portada': { category: 'Introducción', modulo: { nombre: 'Inicio', ruta: '/' } },
  'El gemelo digital': { category: 'Arquitectura del sistema', modulo: { nombre: 'Gemelo digital', ruta: '/panel#gemelo' } },
  'Mover el modelo 3D': { category: 'Arquitectura del sistema', modulo: { nombre: 'Gemelo digital', ruta: '/panel#gemelo' } },
  'Opciones de representación': { category: 'Arquitectura del sistema', modulo: { nombre: 'Gemelo digital', ruta: '/panel#gemelo' } },
  'Componentes y ficha técnica': { category: 'Arquitectura del sistema', modulo: { nombre: 'Gemelo digital', ruta: '/panel#gemelo' } },
  'Pantalla completa': { category: 'Arquitectura del sistema', modulo: { nombre: 'Gemelo digital', ruta: '/panel#gemelo' } },
  'Reproducir la telemetría': { category: 'Telemetría', tags: ['Arquitectura del sistema'], modulo: { nombre: 'Gemelo digital', ruta: '/panel#gemelo' } },
  'Pestañas del gemelo': { category: 'Arquitectura del sistema', modulo: { nombre: 'Gemelo digital', ruta: '/panel#gemelo' } },
  'Salud del satélite': { category: 'Telemetría', modulo: { nombre: 'Salud y supervisión', ruta: '/panel#salud' } },
  'Observaciones': { category: 'Comunicaciones RF', tags: ['Telemetría'], modulo: { nombre: 'Observaciones', ruta: '/observations' } },
  'El menú Módulos': { category: 'Introducción', modulo: { nombre: 'Módulos', ruta: null } },
  'Telemetría': { category: 'Telemetría', modulo: { nombre: 'Telemetría', ruta: '/telemetry' } },
  'Enlace RF y Simulación': { category: 'Comunicaciones RF', tags: ['GNU Radio', 'Simulación BPSK'], modulo: { nombre: 'Enlace RF', ruta: '/enlace' } },
  'Análisis': { category: 'Análisis y validación', modulo: { nombre: 'Análisis', ruta: '/analytics' } },
  'Avanzado y Validación': { category: 'Análisis y validación', modulo: { nombre: 'Avanzado', ruta: '/advanced' } },
  'Ayuda y cierre': { category: 'Introducción', modulo: { nombre: 'Plataforma', ruta: null } },
}

const SIN_CLASIFICAR: Clasificacion = { category: 'Introducción', modulo: { nombre: 'Plataforma', ruta: null } }

const capitulos = datosTutorial.capitulos

export const TUTORIALES: Tutorial[] = [
  ...capitulos.map((c, i): Tutorial => {
    const fin = i + 1 < capitulos.length ? capitulos[i + 1].inicio_s : datosTutorial.duracion_s
    const cl = CLASIFICACION[c.titulo] ?? SIN_CLASIFICAR
    return {
      id: `tut-${String(i + 1).padStart(2, '0')}`,
      title: c.titulo,
      description: null,
      category: cl.category,
      tags: cl.tags ?? [],
      thumbnail: FUENTES.tutorial.portada,
      videoUrl: FUENTES.tutorial.videoUrl,
      fuente: 'tutorial',
      start: c.inicio_s,
      duration: fin - c.inicio_s,
      chapter: i + 1,
      order: i + 1,
      modulo: cl.modulo,
    }
  }),
  {
    id: 'promo',
    title: 'STRaND-1 · Video promocional',
    description: null,
    category: 'Introducción',
    tags: [],
    thumbnail: null,
    videoUrl: FUENTES.promo.videoUrl,
    fuente: 'promo',
    start: 0,
    duration: FUENTES.promo.duracion_s,
    chapter: 1,
    order: capitulos.length + 1,
    modulo: { nombre: 'Proyecto STRaND-1', ruta: null },
  },
]

export const fin = (t: Tutorial) => t.start + t.duration

export const coincide = (t: Tutorial, filtro: Filtro) =>
  filtro === 'Todos' || t.category === filtro || t.tags.includes(filtro)

/** Entrada que contiene el instante `s` del archivo `videoUrl`. */
export function entradaEn(videoUrl: string, s: number): Tutorial | undefined {
  const delVideo = TUTORIALES.filter((t) => t.videoUrl === videoUrl)
  return delVideo.find((t) => s >= t.start && s < fin(t)) ?? (s >= 0 ? delVideo.at(-1) : undefined)
}

/** Identificador técnico: TUT-09, PRM-01. */
export const codigo = (t: Tutorial) =>
  `${FUENTES[t.fuente].codigo}-${String(t.chapter).padStart(2, '0')}`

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
