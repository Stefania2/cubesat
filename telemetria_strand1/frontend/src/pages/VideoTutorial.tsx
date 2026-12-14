import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { Link, useSearchParams } from 'react-router-dom'
import { Catalogo } from '../components/tutorial/Catalogo'
import { ListaReproduccion } from '../components/tutorial/ListaReproduccion'
import { Ecualizador } from '../components/tutorial/Miniatura'
import {
  CATEGORIAS,
  FUENTES,
  TUTORIALES,
  codigo,
  coincide,
  entradaEn,
  fechaLarga,
  fin,
  mmss,
  type Filtro,
  type Tutorial,
} from '../components/tutorial/datos'
import { useMiniaturas } from '../components/tutorial/miniaturas'
import { useDescripciones } from '../components/tutorial/vtt'

/* Centro audiovisual del video tutorial: reproductor + lista de reproducción
   + catálogo. Todo sale de los dos videos de public/tutorial/ (ver
   components/tutorial/datos.ts): los capítulos del tutorial son tramos de un
   mismo archivo, así que elegir uno solo mueve el cabezal. */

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

const porId = (id: string | null) => TUTORIALES.find((t) => t.id === id)

export function VideoTutorial() {
  const [params, setParams] = useSearchParams()
  const video = useRef<HTMLVideoElement>(null)
  const reproductor = useRef<HTMLDivElement>(null)

  const [actual, setActual] = useState<Tutorial>(() => porId(params.get('v')) ?? TUTORIALES[0])
  // Salto pendiente para cuando el archivo nuevo tenga metadatos.
  const pendiente = useRef<{ s: number; reproducir: boolean } | null>(
    (() => {
      const t = Number(params.get('t'))
      const inicio = porId(params.get('v'))?.start ?? 0
      return Number.isFinite(t) && t > 0 ? { s: t, reproducir: false } : inicio > 0 ? { s: inicio, reproducir: false } : null
    })(),
  )

  const [filtro, setFiltro] = useState<Filtro>('Todos')
  const [estado, setEstado] = useState<Estado>('cargando')
  const [tiempo, setTiempo] = useState(actual.start)
  const [alto, setAlto] = useState<number | null>(null)
  // Duración leída del archivo (la de datos.ts es la nominal, hasta que carga).
  const [duracion, setDuracion] = useState<number | null>(null)
  const [continua, setContinua] = useState(true)
  const [vistos, setVistos] = useState<Set<string>>(() => new Set())
  const [guardados, setGuardados] = useState<Set<string>>(leerGuardados)
  const [aviso, setAviso] = useState<string | null>(null)
  const [verMas, setVerMas] = useState(false)

  const descripciones = useDescripciones()
  const miniaturas = useMiniaturas()

  const fuente = FUENTES[actual.fuente]
  const lista = useMemo(() => TUTORIALES.filter((t) => coincide(t, filtro)), [filtro])
  const delArchivo = useMemo(
    () => TUTORIALES.filter((t) => t.videoUrl === actual.videoUrl),
    [actual.videoUrl],
  )
  const reproduciendo = estado === 'reproduciendo'

  // La URL identifica el tutorial (?v=tut-09), para compartirlo y recargar.
  useEffect(() => {
    if (params.get('v') === actual.id) return
    setParams({ v: actual.id }, { replace: true })
  }, [actual.id, params, setParams])

  useEffect(() => setVerMas(false), [actual.id])

  const marcarVisto = useCallback((id: string) => {
    setVistos((prev) => (prev.has(id) ? prev : new Set(prev).add(id)))
  }, [])

  /** Siguiente entrada de la lista visible después de `t`. */
  const siguiente = useCallback(
    (t: Tutorial, paso = 1) => {
      const orden = [...lista].sort((a, b) => a.order - b.order)
      return paso > 0
        ? orden.find((x) => x.order > t.order)
        : orden.reverse().find((x) => x.order < t.order)
    },
    [lista],
  )

  const irA = useCallback(
    (t: Tutorial, reproducir = true, desplazar = false) => {
      const v = video.current
      setActual(t)
      setTiempo(t.start)
      if (!v) return
      if (t.videoUrl !== actual.videoUrl) {
        // Cambia el archivo: React cambia el src y el salto espera a los metadatos.
        pendiente.current = { s: t.start, reproducir }
        setEstado('cargando')
        setAlto(null)
        setDuracion(null)
      } else {
        v.currentTime = t.start
        if (reproducir) void v.play().catch(() => {})
      }
      if (desplazar) {
        const caja = reproductor.current?.getBoundingClientRect()
        if (caja && (caja.top < 64 || caja.bottom > window.innerHeight)) {
          reproductor.current?.scrollIntoView({ behavior: 'smooth', block: 'start' })
        }
      }
    },
    [actual.videoUrl],
  )

  const alCargar = () => {
    const v = video.current
    if (!v) return
    setAlto(v.videoHeight || null)
    setDuracion(Number.isFinite(v.duration) ? v.duration : null)
    const p = pendiente.current
    pendiente.current = null
    if (p) v.currentTime = p.s
    setEstado(v.paused ? 'listo' : 'reproduciendo')
    if (p?.reproducir) void v.play().catch(() => {})
  }

  const alAvanzar = () => {
    const v = video.current
    if (!v || pendiente.current) return
    const s = v.currentTime
    setTiempo(s)
    const enCurso = entradaEn(actual.videoUrl, s)
    if (!enCurso || enCurso.id === actual.id) return
    // Cruce natural de un capítulo al siguiente durante la reproducción.
    const natural = !v.paused && Math.abs(s - fin(actual)) < 1.5
    if (natural) marcarVisto(actual.id)
    if (natural && continua && !coincide(enCurso, filtro)) {
      // Con un filtro activo, la reproducción continua salta al siguiente
      // tutorial de la categoría en vez de seguir con el capítulo contiguo.
      const sig = siguiente(actual)
      if (sig) irA(sig, true)
      else v.pause()
      return
    }
    setActual(enCurso)
  }

  const alTerminar = () => {
    marcarVisto(actual.id)
    setEstado('fin')
    if (!continua) return
    const sig = siguiente(actual)
    if (sig) irA(sig, true)
  }

  const compartir = async () => {
    const url = new URL('/tutorial', window.location.origin)
    url.searchParams.set('v', actual.id)
    const s = Math.floor(video.current?.currentTime ?? 0)
    if (s > actual.start + 2) url.searchParams.set('t', String(s))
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
    descripciones[actual.id] ??
    actual.description ??
    (fuente.subtitulos ? null : 'Descripción pendiente: este video aún no tiene descripción ni subtítulos.')
  const anterior = siguiente(actual, -1)
  const posterior = siguiente(actual, 1)
  const guardado = guardados.has(actual.id)
  const totalSegundos = Object.values(FUENTES).reduce((a, f) => a + f.duracion_s, 0)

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
            <dd className="mt-0.5 text-navy-dark tnum">{Object.keys(FUENTES).length}</dd>
          </div>
          <div>
            <dt className="text-ink-mute">ENTRADAS</dt>
            <dd className="mt-0.5 text-navy-dark tnum">{TUTORIALES.length}</dd>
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
            const n = TUTORIALES.filter((t) => coincide(t, c)).length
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
              key={actual.videoUrl}
              className="block aspect-video w-full bg-black"
              src={actual.videoUrl}
              poster={fuente.portada ?? miniaturas.get(actual.id)}
              controls
              preload="metadata"
              playsInline
              onLoadedMetadata={alCargar}
              onTimeUpdate={alAvanzar}
              onPlay={() => setEstado('reproduciendo')}
              onPlaying={() => setEstado('reproduciendo')}
              onPause={() => setEstado((e) => (e === 'fin' ? e : 'pausa'))}
              onWaiting={() => setEstado('cargando')}
              onEnded={alTerminar}
            >
              {fuente.subtitulos && (
                <track kind="captions" src={fuente.subtitulos} srcLang="es" label="Español" default />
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
                  {mmss(tiempo)} <span className="text-ink-mute">/ {mmss(duracion ?? fuente.duracion_s)}</span>
                </span>
                <span className="text-ink-soft">
                  {fuente.subtitulos ? 'CC · ES' : 'SIN SUBTÍTULOS'}
                </span>
                <span className="border border-line px-1.5 py-px text-navy-dark">
                  {alto ?? fuente.alto_px}p{(alto ?? fuente.alto_px) >= 1080 ? ' · FHD' : (alto ?? fuente.alto_px) >= 720 ? ' · HD' : ''}
                </span>
                <span className="ml-auto text-ink-mute">
                  {delArchivo.length > 1 ? `CAP ${actual.chapter}/${delArchivo.length}` : codigo(actual)}
                </span>
              </div>

              {/* Progreso por capítulos: cada segmento salta a su capítulo. */}
              <div className="mt-2.5 flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => anterior && irA(anterior)}
                  disabled={!anterior}
                  className="shrink-0 border border-line px-1.5 py-0.5 font-mono text-[11px] text-ink-soft transition-colors hover:border-line-fuerte hover:text-navy-dark disabled:opacity-35"
                  aria-label={anterior ? `Anterior: ${anterior.title}` : 'No hay tutorial anterior'}
                  title={anterior?.title}
                >
                  ◂
                </button>
                <div className="flex h-5 flex-1 items-center gap-[2px]" aria-label="Capítulos del video">
                  {delArchivo.map((t) => {
                    const lleno = Math.min(1, Math.max(0, (tiempo - t.start) / t.duration))
                    const fuera = !coincide(t, filtro)
                    return (
                      <button
                        key={t.id}
                        type="button"
                        onClick={() => irA(t)}
                        title={`${t.chapter}. ${t.title} · ${mmss(t.start)}`}
                        aria-label={`Capítulo ${t.chapter}: ${t.title}`}
                        aria-current={t.id === actual.id ? 'true' : undefined}
                        style={{ flexGrow: t.duration }}
                        className={`group relative h-full basis-0 ${fuera ? 'opacity-35' : ''}`}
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
                  onClick={() => posterior && irA(posterior)}
                  disabled={!posterior}
                  className="shrink-0 border border-line px-1.5 py-0.5 font-mono text-[11px] text-ink-soft transition-colors hover:border-line-fuerte hover:text-navy-dark disabled:opacity-35"
                  aria-label={posterior ? `Siguiente: ${posterior.title}` : 'No hay tutorial siguiente'}
                  title={posterior?.title}
                >
                  ▸
                </button>
              </div>
            </div>
          </div>

          {/* ── Ficha del tutorial ─────────────────────────────────────────── */}
          <div className="mt-5">
            <div className="flex flex-wrap items-center gap-2 font-mono text-[10.5px] tracking-[0.1em]">
              <span className="border border-rojo/60 px-1.5 py-0.5 font-semibold text-rojo">{codigo(actual)}</span>
              <span className="border border-line px-1.5 py-0.5 uppercase text-ink-soft">{actual.category}</span>
              <span className="border border-line px-1.5 py-0.5 uppercase text-ink-soft">
                Módulo · {actual.modulo.nombre}
              </span>
            </div>
            <h2 className="mt-3 text-xl font-semibold leading-snug tracking-tight text-navy-dark sm:text-2xl">
              {actual.title}
            </h2>
            <p className="mt-1.5 font-mono text-[11px] tracking-[0.06em] text-ink-soft">
              {delArchivo.length > 1 && <>Capítulo {actual.chapter} de {delArchivo.length} · </>}
              {mmss(actual.duration)} · publicado el {fechaLarga(fuente.publicado)}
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
                {actual.modulo.ruta && (
                  <Link
                    to={actual.modulo.ruta}
                    className="enlace-flecha rounded-md border border-line px-3 py-1.5 text-[13px] font-medium text-ink-soft transition-colors hover:border-line-fuerte hover:text-navy-dark"
                  >
                    Abrir {actual.modulo.nombre} <span className="flecha" aria-hidden>→</span>
                  </Link>
                )}
                <button
                  type="button"
                  onClick={() => void compartir()}
                  className="inline-flex items-center gap-2 rounded-md border border-line px-3 py-1.5 text-[13px] font-medium text-ink-soft transition-colors hover:border-line-fuerte hover:text-navy-dark"
                >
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
                  {fuente.subtitulos && (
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
          </div>
        </div>

        <ListaReproduccion
          lista={lista}
          total={TUTORIALES.length}
          filtro={filtro}
          actual={actual}
          reproduciendo={reproduciendo}
          vistos={vistos}
          miniaturas={miniaturas}
          continua={continua}
          onContinua={setContinua}
          onElegir={(t) => irA(t)}
        />
      </div>

      <Catalogo
        lista={lista}
        actual={actual}
        reproduciendo={reproduciendo}
        vistos={vistos}
        descripciones={descripciones}
        miniaturas={miniaturas}
        onElegir={(t) => irA(t, true, true)}
      />
    </div>
  )
}
