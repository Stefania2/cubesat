import { StatusDot } from '../ui'
import { Miniatura } from './Miniatura'
import { codigo, type Filtro, type Video } from './datos'

export function Catalogo({
  lista,
  filtro,
  actual,
  reproduciendo,
  vistos,
  descripciones,
  miniaturas,
  onElegir,
}: {
  lista: Video[]
  filtro: Filtro
  actual: Video
  reproduciendo: boolean
  vistos: Set<string>
  descripciones: Record<string, string>
  miniaturas: Map<string, string>
  onElegir: (v: Video) => void
}) {
  return (
    <section className="mt-12 border-t border-line pt-8" aria-labelledby="explorar-tutoriales">
      <div className="mb-6 flex flex-wrap items-end justify-between gap-3">
        <div>
          <div className="antetitulo">Catálogo</div>
          <h2
            id="explorar-tutoriales"
            className="mt-2 text-lg font-bold uppercase tracking-[0.08em] text-navy-dark sm:text-xl"
          >
            Explorar tutoriales
          </h2>
        </div>
        <span className="font-mono text-[11px] tracking-[0.08em] text-ink-soft">
          {lista.length} {lista.length === 1 ? 'VIDEO' : 'VIDEOS'}
        </span>
      </div>

      {lista.length === 0 ? (
        <div className="miniatura-pendiente border border-dashed border-line px-6 py-12 text-center">
          <p className="font-mono text-[11px] tracking-[0.14em] text-ink-mute">SIN TRANSMISIONES · {filtro.toUpperCase()}</p>
          <p className="mt-2 text-sm text-ink-soft">
            Todavía no hay videos en esta categoría. Se irán agregando.
          </p>
        </div>
      ) : (
        <ul className="grid gap-x-5 gap-y-8 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4">
          {lista.map((v) => {
            const activo = v.id === actual.id
            const desc = v.description ?? descripciones[v.id] ?? (v.subtitulos ? null : 'Descripción pendiente.')
            return (
              <li key={v.id}>
                <button
                  type="button"
                  onClick={() => onElegir(v)}
                  className="tarjeta-video group block w-full text-left"
                  aria-label={`Reproducir ${v.title}`}
                >
                  <div className="relative">
                    <Miniatura
                      video={v}
                      fotograma={miniaturas.get(v.id)}
                      activo={activo}
                      reproduciendo={activo && reproduciendo}
                      className="transition-colors group-hover:border-line-fuerte"
                    />
                    {!activo && (
                      <span
                        className="pointer-events-none absolute inset-0 flex items-center justify-center opacity-0 transition-opacity duration-200 group-hover:opacity-100 group-focus-visible:opacity-100"
                        aria-hidden
                      >
                        <span className="flex size-11 items-center justify-center rounded-full border border-white/40 bg-canvas/80 backdrop-blur-sm">
                          <svg width="14" height="14" viewBox="0 0 14 14">
                            <path d="M4 2.5v9l7.5-4.5z" fill="#fff" />
                          </svg>
                        </span>
                      </span>
                    )}
                  </div>
                  <div className="mt-3 flex items-center gap-2 font-mono text-[10.5px] tracking-[0.08em]">
                    <span className="text-rojo">N.º {String(v.order).padStart(2, '0')}</span>
                    <span className="text-ink-mute">·</span>
                    <span className="truncate uppercase text-ink-soft">{v.category}</span>
                  </div>
                  <h3 className="mt-1.5 line-clamp-2 text-[15px] font-semibold leading-snug text-navy-dark">
                    {v.title}
                  </h3>
                  {desc ? (
                    <p className="mt-1.5 line-clamp-2 text-[13px] leading-relaxed text-ink-soft">{desc}</p>
                  ) : (
                    <span className="esqueleto mt-2 block h-8 rounded-sm" aria-hidden />
                  )}
                  <div className="mt-2.5 flex items-center gap-1.5 font-mono text-[10px] tracking-[0.1em]">
                    {vistos.has(v.id) ? (
                      <span className="text-ok">✓ VISTO</span>
                    ) : (
                      <>
                        <StatusDot tono="normal" />
                        <span className="text-ok">DISPONIBLE</span>
                      </>
                    )}
                    <span className="ml-auto text-ink-mute">{codigo(v)}</span>
                  </div>
                </button>
              </li>
            )
          })}
        </ul>
      )}
    </section>
  )
}
