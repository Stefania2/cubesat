import { StatusDot } from '../ui'
import { Miniatura } from './Miniatura'
import { FUENTES, codigo, type Tutorial } from './datos'

export function Catalogo({
  lista,
  actual,
  reproduciendo,
  vistos,
  descripciones,
  miniaturas,
  onElegir,
}: {
  lista: Tutorial[]
  actual: Tutorial
  reproduciendo: boolean
  vistos: Set<string>
  descripciones: Record<string, string>
  miniaturas: Map<string, string>
  onElegir: (t: Tutorial) => void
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
          {lista.length} {lista.length === 1 ? 'ENTRADA' : 'ENTRADAS'}
        </span>
      </div>

      {lista.length === 0 ? (
        <p className="text-sm text-ink-soft">No hay tutoriales en esta categoría.</p>
      ) : (
        <ul className="grid gap-x-5 gap-y-8 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4">
          {lista.map((t) => {
            const activo = t.id === actual.id
            const desc =
              descripciones[t.id] ??
              t.description ??
              (FUENTES[t.fuente].subtitulos ? null : 'Descripción pendiente.')
            return (
              <li key={t.id}>
                <button
                  type="button"
                  onClick={() => onElegir(t)}
                  className="tarjeta-video group block w-full text-left"
                  aria-label={`Reproducir ${t.title}`}
                >
                  <div className="relative">
                    <Miniatura
                      tutorial={t}
                      fotograma={miniaturas.get(t.id)}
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
                    <span className="text-rojo">CAP {String(t.chapter).padStart(2, '0')}</span>
                    <span className="text-ink-mute">·</span>
                    <span className="truncate uppercase text-ink-soft">{t.category}</span>
                  </div>
                  <h3 className="mt-1.5 line-clamp-2 text-[15px] font-semibold leading-snug text-navy-dark">
                    {t.title}
                  </h3>
                  {desc ? (
                    <p className="mt-1.5 line-clamp-2 text-[13px] leading-relaxed text-ink-soft">{desc}</p>
                  ) : (
                    <span className="esqueleto mt-2 block h-8 rounded-sm" aria-hidden />
                  )}
                  <div className="mt-2.5 flex items-center gap-1.5 font-mono text-[10px] tracking-[0.1em]">
                    {vistos.has(t.id) ? (
                      <span className="text-ok">✓ VISTO</span>
                    ) : (
                      <>
                        <StatusDot tono="normal" />
                        <span className="text-ok">DISPONIBLE</span>
                      </>
                    )}
                    <span className="ml-auto text-ink-mute">{codigo(t)}</span>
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
