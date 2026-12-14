import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { Link, useSearchParams } from 'react-router-dom'
import { Catalogo } from '../components/tutorial/Catalogo'
import { ListaReproduccion } from '../components/tutorial/ListaReproduccion'
import { Ecualizador } from '../components/tutorial/Miniatura'
import {
  CATEGORIAS,
  VIDEOS,
  capituloEn,
  codigo,
  coincide,
  fechaLarga,
  mmss,
  type Filtro,
  type Video,
} from '../components/tutorial/datos'
import { useMiniaturas } from '../components/tutorial/miniaturas'
import { useDescripciones } from '../components/tutorial/vtt'

/* Centro audiovisual de la plataforma: reproductor + lista de reproducción +
   catálogo. Una entrada por video (components/tutorial/datos.ts explica cómo
   agregar más); los videos con capítulos los muestran bajo el reproductor y
   en la barra de progreso. */

type Estado = 'cargando' | 'listo' | 'reproduciendo' | 'pausa' | 'fin'

const ETIQUETA_ESTADO: Record<Estado, string> = {
  cargando: 'CARGANDO',
  listo: 'EN ESPERA',
  reproduciendo: 'EN EMISIÓN',
  pausa: 'EN PAUSA',
  fin: 'FINALIZADO',
}

const CLAVE_GUARDADOS = 'strand1.tutorial.guardados'

function leerGuardados(): Set<string> {
  try {
    return new Set(JSON.parse(localStorage.getItem(CLAVE_GUARDADOS) ?? '[]') as string[])
  } catch {
    return new Set()
  }
}

/** Video e instante de inicio según la URL. Acepta ?v=<id>&t=<s> y los enlaces
 *  anteriores por capítulo (?v=tut-09), que abren el tutorial en ese capítulo. */
function desdeUrl(params: URLSearchParams): { video: Video; s: number } {
  const id = params.get('v') ?? ''
  const t = Number(params.get('t'))
  const cap = /^tut-(\d+)$/.exec(id)
  if (cap) {
    const video = VIDEOS.find((v) => v.id === 'tutorial') ?? VIDEOS[0]
    return { video, s: video.capitulos[Number(cap[1]) - 1]?.inicio ?? 0 }
  }
  const video = VIDEOS.find((v) => v.id === id) ?? VIDEOS[0]
  return { video, s: Number.isFinite(t) && t > 0 ? t : 0 }
}

const BOTON_SECUNDARIO =
  'inline-flex items-center gap-2 rounded-md border border-line px-3 py-1.5 text-[13px] font-medium text-ink-soft transition-colors hover:border-line-fuerte hover:text-navy-dark'

export function VideoTutorial() {
  const [params, setParams] = useSearchParams()
  const video = useRef<HTMLVideoElement>(null)
  const reproductor = useRef<HTMLDivElement>(null)

  const [inicial] = useState(() => desdeUrl(params))
  const [actual, setActual] = useState<Video>(inicial.video)
  // Salto pendiente para cuando el archivo tenga metadatos.
  const pendiente = useRef<{ s: number; reproducir: boolean } | null>(
    inicial.s > 0 ? { s: inicial.s, reproducir: false } : null,
  )

  const [filtro, setFiltro] = useState<Filtro>('Todos')
  const [estado, setEstado] = useState<Estado>('cargando')
  const [tiempo, setTiempo] = useState(inicial.s)
  const [alto, setAlto] = useState<number | null>(null)
  const [duracion, setDuracion] = useState<number | null>(null)
  const [continua, setContinua] = useState(true)
  const [vistos, setVistos] = useState<Set<string>>(() => new Set())
  const [guardados, setGuardados] = useState<Set<string>>(leerGuardados)
  const [aviso, setAviso] = useState<string | null>(null)
  const [verMas, setVerMas] = useState(false)

  const descripciones = useDescripciones()
  const miniaturas = useMiniaturas()

  const lista = useMemo(() => VIDEOS.filter((v) => coincide(v, filtro)), [filtro])
  const reproduciendo = estado === 'reproduciendo'
  const capitulo = capituloEn(actual, tiempo)
  const conCapitulos = actual.capitulos.length > 1

  // La URL identifica el video (?v=promo), para compartirlo y recargar.
  useEffect(() => {
    if (params.get('v') === actual.id) return
    setParams({ v: actual.id }, { replace: true })
  }, [actual.id, params, setParams])

  useEffect(() => setVerMas(false), [actual.id])

  /** Video siguiente (o anterior) en la lista visible. */
  const vecino = useCallback(
    (v: Video, paso: 1 | -1) => {
      const i = lista.findIndex((x) => x.id === v.id)
      if (i >= 0) return lista[i + paso]
      return paso > 0 ? lista.find((x) => x.order > v.order) : [...lista].reverse().find((x) => x.order < v.order)
    },
    [lista],
  )

  const reproducir = useCallback(
    (v: Video, s = 0, desplazar = false) => {
      const el = video.current
      if (v.id !== actual.id) {
        // Cambia el archivo: React monta el <video> nuevo y el salto espera a los metadatos.
        pendiente.current = { s, reproducir: true }
        setActual(v)
        setTiempo(s)
        setEstado('cargando')
        setAlto(null)
        setDuracion(null)
      } else if (el) {
        el.currentTime = s
        setTiempo(s)
        void el.play().catch(() => {})
      }
      if (desplazar) {
        const caja = reproductor.current?.getBoundingClientRect()
        if (caja && (caja.top < 64 || caja.bottom > window.innerHeight)) {
          reproductor.current?.scrollIntoView({ behavior: 'smooth', block: 'start' })
        }
      }
    },
    [actual.id],
  )

  const alCargar = () => {
    const el = video.current
    if (!el) return
    setAlto(el.videoHeight || null)
    setDuracion(Number.isFinite(el.duration) ? el.duration : null)
    const p = pendiente.current
    pendiente.current = null
    if (p) el.currentTime = p.s
    setEstado(el.paused ? 'listo' : 'reproduciendo')
    if (p?.reproducir) void el.play().catch(() => {})
  }

  const alTerminar = () => {
    setVistos((prev) => new Set(prev).add(actual.id))
    setEstado('fin')
    const sig = continua ? vecino(actual, 1) : undefined
    if (sig) reproducir(sig)
  }

  /** ◂ ▸: capítulo anterior/siguiente; en los extremos, el video vecino. */
  const capAnterior = capitulo && capitulo.numero > 1 ? actual.capitulos[capitulo.numero - 2] : undefined
  const capSiguiente = capitulo ? actual.capitulos[capitulo.numero] : undefined
  const videoAnterior = vecino(actual, -1)
  const videoSiguiente = vecino(actual, 1)
  const irAnterior = () =>
    capAnterior ? reproducir(actual, capAnterior.inicio) : videoAnterior && reproducir(videoAnterior)
  const irSiguiente = () =>
    capSiguiente ? reproducir(actual, capSiguiente.inicio) : videoSiguiente && reproducir(videoSiguiente)
  const etiquetaAnterior = capAnterior?.titulo ?? videoAnterior?.title
  const etiquetaSiguiente = capSiguiente?.titulo ?? videoSiguiente?.title

  const compartir = async () => {
    const url = new URL('/tutorial', window.location.origin)
    url.searchParams.set('v', actual.id)
    const s = Math.floor(video.current?.currentTime ?? 0)
    if (s > 2) url.searchParams.set('t', String(s))
    const enlace = url.toString()
    try {
      if (navigator.share && window.matchMedia('(pointer: coarse)').matches) {
        await navigator.share({ title: `STRaND-1 · ${actual.title}`, url: enlace })
        return
      }
      await navigator.clipboard.writeText(enlace)
      setAviso('Enlace copiado')
    } catch (e) {
      if ((e as Error).name !== 'AbortError') setAviso('No se pudo copiar el enlace')
    }
  }

  useEffect(() => {
    if (!aviso) return
    const id = window.setTimeout(() => setAviso(null), 2200)
    return () => window.clearTimeout(id)
  }, [aviso])

  const alternarGuardado = () => {
    setGuardados((prev) => {
      const nuevo = new Set(prev)
      if (nuevo.has(actual.id)) nuevo.delete(actual.id)
      else nuevo.add(actual.id)
      try {
        localStorage.setItem(CLAVE_GUARDADOS, JSON.stringify([...nuevo]))
      } catch {
        // Sin almacenamiento: queda guardado solo en esta visita.
      }
      return nuevo
    })
  }

  const descripcion =
    actual.description ??
    descripciones[actual.id] ??
    (actual.subtitulos ? null : 'Descripción pendiente: este video aún no tiene descripción ni subtítulos.')
  const guardado = guardados.has(actual.id)
  const totalSegundos = VIDEOS.reduce((a, v) => a + v.duration, 0)
  const duracionActual = duracion ?? actual.duration
  const altoActual = alto ?? actual.alto_px
  // Tramos de la barra de progreso: los capítulos, o el video entero.
  const tramos = conCapitulos
    ? actual.capitulos
    : [{ numero: 1, titulo: actual.title, inicio: 0, fin: duracionActual }]

  return (
    <div>
      {/* ── Cabecera del espacio audiovisual ─────────────────────────────── */}
      <header className="mb-6 flex flex-wrap items-end justify-between gap-4">
        <div>
          <div className="antetitulo">Centro audiovisual · STRaND-1</div>
          <h1 className="mt-3 text-2xl font-bold uppercase tracking-[0.08em] text-navy-dark sm:text-3xl">
            Video tutorial de la web app
          </h1>
          <p className="mt-2 max-w-3xl text-[15px] leading-relaxed text-ink-soft">
            Centro de simulación y análisis de telemetría satelital.
          </p>
        </div>
        <dl className="flex gap-5 font-mono text-[11px] tracking-[0.08em]">
          <div>
            <dt className="text-ink-mute">VIDEOS</dt>
            <dd className="mt-0.5 text-navy-dark tnum">{VIDEOS.length}</dd>
          </div>
          <div>
            <dt className="text-ink-mute">DURACIÓN</dt>
            <dd className="mt-0.5 text-navy-dark tnum">{mmss(totalSegundos)}</dd>
          </div>
        </dl>
      </header>

      {/* ── Categorías ───────────────────────────────────────────────────── */}
      <div className="relative -mx-4 mb-6 sm:mx-0">
        <div
          className="desliza-sin-barra flex gap-2 overflow-x-auto px-4 pb-1 sm:flex-wrap sm:px-0"
          role="group"
          aria-label="Filtrar por categoría"
        >
          {CATEGORIAS.map((c) => {
            const n = VIDEOS.filter((v) => coincide(v, c)).length
            const activo = c === filtro
            return (
              <button
                key={c}
                type="button"
                aria-pressed={activo}
                onClick={() => setFiltro(c)}
                className={`flex shrink-0 items-center gap-2 whitespace-nowrap rounded-md border px-3.5 py-1.5 text-[13px] font-medium transition-colors duration-200 ${
                  activo
                    ? 'border-rojo bg-rojo/15 text-navy-dark'
                    : n === 0
                      ? 'border-line text-ink-mute hover:border-line-fuerte hover:text-ink-soft'
                      : 'border-line text-ink-soft hover:border-line-fuerte hover:text-navy-dark'
                }`}
              >
                {c}
                <span className={`font-mono text-[10.5px] tnum ${activo ? 'text-rojo' : 'text-ink-mute'}`}>{n}</span>
              </button>
            )
          })}
        </div>
      </div>

      {/* ── Reproductor + lista ──────────────────────────────────────────── */}
      <div className="grid gap-6 lg:grid-cols-[minmax(0,72fr)_minmax(19rem,28fr)]">
        <div className="min-w-0">
          <div ref={reproductor} className="scroll-mt-20 border border-line bg-black">
            <video
              ref={video}
              key={actual.id}
              className="block aspect-video w-full bg-black"
              src={actual.videoUrl}
              poster={actual.thumbnail ?? miniaturas.get(actual.id)}
              controls
              preload="metadata"
              playsInline
              onLoadedMetadata={alCargar}
              onTimeUpdate={() => video.current && !pendiente.current && setTiempo(video.current.currentTime)}
              onPlay={() => setEstado('reproduciendo')}
              onPlaying={() => setEstado('reproduciendo')}
              onPause={() => setEstado((e) => (e === 'fin' ? e : 'pausa'))}
              onWaiting={() => setEstado('cargando')}
              onEnded={alTerminar}
            >
              {actual.subtitulos && (
                <track kind="captions" src={actual.subtitulos} srcLang="es" label="Español" default />
              )}
              Tu navegador no puede reproducir este video.{' '}
              <a href={actual.videoUrl} className="text-navy underline">Descárgalo aquí</a>.
            </video>

            {/* Barra de estado de la transmisión */}
            <div className="border-t border-line bg-panel px-3 py-2.5 sm:px-4">
              <div className="flex flex-wrap items-center gap-x-4 gap-y-1.5 font-mono text-[10.5px] tracking-[0.1em]">
                <span
                  className={`flex items-center gap-2 font-semibold ${
                    reproduciendo ? 'text-rojo' : estado === 'fin' ? 'text-ok' : 'text-ink-soft'
                  }`}
                  role="status"
                >
                  <Ecualizador activo={reproduciendo} />
                  {ETIQUETA_ESTADO[estado]}
                </span>
                <span className="text-navy-dark tnum">
                  {mmss(tiempo)} <span className="text-ink-mute">/ {mmss(duracionActual)}</span>
                </span>
                <span className="text-ink-soft">{actual.subtitulos ? 'CC · ES' : 'SIN SUBTÍTULOS'}</span>
                <span className="border border-line px-1.5 py-px text-navy-dark">
                  {altoActual}p{altoActual >= 1080 ? ' · FHD' : altoActual >= 720 ? ' · HD' : ''}
                </span>
                <span className="ml-auto text-ink-mute">
                  {conCapitulos && capitulo ? `CAP ${capitulo.numero}/${actual.capitulos.length}` : codigo(actual)}
                </span>
              </div>

              <div className="mt-2.5 flex items-center gap-2">
                <button
                  type="button"
                  onClick={irAnterior}
                  disabled={!etiquetaAnterior}
                  className="shrink-0 border border-line px-1.5 py-0.5 font-mono text-[11px] text-ink-soft transition-colors hover:border-line-fuerte hover:text-navy-dark disabled:opacity-35"
                  aria-label={etiquetaAnterior ? `Anterior: ${etiquetaAnterior}` : 'Sin anterior'}
                  title={etiquetaAnterior}
                >
                  ◂
                </button>
                <div className="flex h-5 flex-1 items-center gap-[2px]" aria-label={conCapitulos ? 'Capítulos del video' : 'Progreso del video'}>
                  {tramos.map((c) => {
                    const lleno = Math.min(1, Math.max(0, (tiempo - c.inicio) / (c.fin - c.inicio || 1)))
                    return (
                      <button
                        key={c.numero}
                        type="button"
                        onClick={() => reproducir(actual, c.inicio)}
                        title={`${conCapitulos ? `${c.numero}. ` : ''}${c.titulo} · ${mmss(c.inicio)}`}
                        aria-label={conCapitulos ? `Capítulo ${c.numero}: ${c.titulo}` : 'Reproducir desde el inicio'}
                        aria-current={capitulo?.numero === c.numero && conCapitulos ? 'true' : undefined}
                        style={{ flexGrow: c.fin - c.inicio }}
                        className="group relative h-full basis-0"
                      >
                        <span className="absolute inset-x-0 top-1/2 h-1 -translate-y-1/2 overflow-hidden bg-line transition-[height] group-hover:h-2">
                          <span className="block h-full bg-rojo" style={{ width: `${lleno * 100}%` }} />
                        </span>
                      </button>
                    )
                  })}
                </div>
                <button
                  type="button"
                  onClick={irSiguiente}
                  disabled={!etiquetaSiguiente}
                  className="shrink-0 border border-line px-1.5 py-0.5 font-mono text-[11px] text-ink-soft transition-colors hover:border-line-fuerte hover:text-navy-dark disabled:opacity-35"
                  aria-label={etiquetaSiguiente ? `Siguiente: ${etiquetaSiguiente}` : 'Sin siguiente'}
                  title={etiquetaSiguiente}
                >
                  ▸
                </button>
              </div>
            </div>
          </div>

          {/* ── Ficha del video ────────────────────────────────────────────── */}
          <div className="mt-5">
            <div className="flex flex-wrap items-center gap-2 font-mono text-[10.5px] tracking-[0.1em]">
              <span className="border border-rojo/60 px-1.5 py-0.5 font-semibold text-rojo">{codigo(actual)}</span>
              <span className="border border-line px-1.5 py-0.5 uppercase text-ink-soft">{actual.category}</span>
              {actual.modulo && (
                <span className="border border-line px-1.5 py-0.5 uppercase text-ink-soft">
                  Módulo · {actual.modulo.nombre}
                </span>
              )}
            </div>
            <h2 className="mt-3 text-xl font-semibold leading-snug tracking-tight text-navy-dark sm:text-2xl">
              {actual.title}
            </h2>
            <p className="mt-1.5 font-mono text-[11px] tracking-[0.06em] text-ink-soft">
              {mmss(duracionActual)}
              {conCapitulos && ` · ${actual.capitulos.length} capítulos`}
              {actual.publicado ? ` · publicado el ${fechaLarga(actual.publicado)}` : ' · fecha de publicación pendiente'}
            </p>

            <div className="mt-4 flex flex-wrap items-center justify-between gap-4 border-y border-line py-3.5">
              <div className="flex items-center gap-3">
                <div className="relative flex size-10 shrink-0 items-center justify-center border border-line-fuerte font-mono text-[12px] font-semibold text-navy-dark">
                  RF
                  <span className="absolute -right-px -top-px size-2 bg-rojo" aria-hidden />
                </div>
                <div>
                  <div className="text-sm font-semibold uppercase tracking-[0.12em] text-navy-dark">STRaND-1</div>
                  <div className="font-mono text-[10.5px] tracking-[0.08em] text-ink-soft">
                    NORAD 39090 · Plataforma de telemetría
                  </div>
                </div>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                {actual.modulo?.ruta && (
                  <Link to={actual.modulo.ruta} className={`enlace-flecha ${BOTON_SECUNDARIO}`}>
                    Abrir {actual.modulo.nombre} <span className="flecha" aria-hidden>→</span>
                  </Link>
                )}
                <button type="button" onClick={() => void compartir()} className={BOTON_SECUNDARIO}>
                  <svg width="14" height="14" viewBox="0 0 14 14" fill="none" aria-hidden>
                    <path d="M8 2.5h3.5V6M11.5 2.5 6 8M10 8.5v3H2.5V4h3" stroke="currentColor" strokeWidth="1.3" />
                  </svg>
                  Compartir
                </button>
                <button
                  type="button"
                  onClick={alternarGuardado}
                  aria-pressed={guardado}
                  className={`inline-flex items-center gap-2 rounded-md border px-3 py-1.5 text-[13px] font-medium transition-colors ${
                    guardado
                      ? 'border-rojo/70 text-navy-dark'
                      : 'border-line text-ink-soft hover:border-line-fuerte hover:text-navy-dark'
                  }`}
                >
                  <svg width="12" height="14" viewBox="0 0 12 14" aria-hidden>
                    <path
                      d="M1.5 1.5h9v11L6 9.5l-4.5 3z"
                      fill={guardado ? 'var(--color-rojo)' : 'none'}
                      stroke={guardado ? 'var(--color-rojo)' : 'currentColor'}
                      strokeWidth="1.3"
                    />
                  </svg>
                  {guardado ? 'Guardado' : 'Guardar'}
                </button>
                <span className="min-w-[7rem] font-mono text-[11px] text-ok" role="status" aria-live="polite">
                  {aviso}
                </span>
              </div>
            </div>

            <div className="mt-4 bg-blue-lighter px-4 py-3.5">
              {descripcion ? (
                <>
                  <p className={`text-sm leading-relaxed text-ink ${verMas ? '' : 'line-clamp-3'}`}>{descripcion}</p>
                  {descripcion.length > 140 && (
                    <button
                      type="button"
                      onClick={() => setVerMas((v) => !v)}
                      className="mt-1.5 text-[13px] font-medium text-navy hover:underline"
                    >
                      {verMas ? 'Mostrar menos' : 'Mostrar más'}
                    </button>
                  )}
                  {actual.subtitulos && (
                    <p className="mt-2 text-xs text-ink-mute">
                      Narración con voz sintética. Los subtítulos se pueden activar o desactivar desde el
                      reproductor.
                    </p>
                  )}
                </>
              ) : (
                <span className="esqueleto block h-12 rounded-sm" aria-hidden />
              )}
            </div>

            {/* Capítulos del video, si los tiene */}
            {conCapitulos && (
              <div className="mt-5">
                <h3 className="flex flex-wrap items-center gap-2.5 font-mono text-[12px] font-semibold tracking-[0.14em] text-navy-dark">
                  <span className="size-1.5 shrink-0 bg-rojo" aria-hidden />
                  CAPÍTULOS
                  <span className="font-sans text-xs font-normal tracking-normal text-ink-mute">
                    Pulsa uno para saltar a esa parte del video.
                  </span>
                </h3>
                <ol className="mt-3 grid gap-x-4 sm:grid-cols-2">
                  {actual.capitulos.map((c) => {
                    const activo = capitulo?.numero === c.numero
                    return (
                      <li key={c.numero}>
                        <button
                          type="button"
                          onClick={() => reproducir(actual, c.inicio)}
                          aria-current={activo ? 'true' : undefined}
                          className={`flex w-full items-baseline gap-3 border-l-2 px-2 py-1.5 text-left text-sm transition-colors ${
                            activo
                              ? 'border-rojo bg-blue-lighter text-navy-dark'
                              : 'border-transparent text-ink-soft hover:border-line-fuerte hover:bg-blue-lighter hover:text-navy-dark'
                          }`}
                        >
                          <span className="w-10 shrink-0 font-mono text-xs text-navy tnum">{mmss(c.inicio)}</span>
                          <span>
                            <span className="sr-only">Capítulo {c.numero}: </span>
                            {c.titulo}
                          </span>
                        </button>
                      </li>
                    )
                  })}
                </ol>
              </div>
            )}
          </div>
        </div>

        <ListaReproduccion
          lista={lista}
          total={VIDEOS.length}
          filtro={filtro}
          actual={actual}
          reproduciendo={reproduciendo}
          vistos={vistos}
          miniaturas={miniaturas}
          continua={continua}
          onContinua={setContinua}
          onElegir={(v) => reproducir(v)}
        />
      </div>

      <Catalogo
        lista={lista}
        filtro={filtro}
        actual={actual}
        reproduciendo={reproduciendo}
        vistos={vistos}
        descripciones={descripciones}
        miniaturas={miniaturas}
        onElegir={(v) => reproducir(v, 0, true)}
      />
    </div>
  )
}
