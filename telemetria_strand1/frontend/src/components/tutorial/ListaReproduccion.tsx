import { useEffect, useRef } from 'react'
import { Miniatura } from './Miniatura'
import { codigo, mmss, type Filtro, type Video } from './datos'

export function ListaReproduccion({
  lista,
  total,
  filtro,
  actual,
  reproduciendo,
  vistos,
  miniaturas,
  continua,
  onContinua,
  onElegir,
}: {
  lista: Video[]
  total: number
  filtro: Filtro
  actual: Video
  reproduciendo: boolean
  vistos: Set<string>
  miniaturas: Map<string, string>
  continua: boolean
  onContinua: (v: boolean) => void
  onElegir: (v: Video) => void
}) {
  const caja = useRef<HTMLOListElement>(null)
  const posicion = lista.findIndex((v) => v.id === actual.id)

  // Mantiene visible el video en curso dentro de su propio desplazamiento,
  // sin mover la página.
  useEffect(() => {
    const ol = caja.current
    const li = ol?.querySelector<HTMLElement>('[aria-current="true"]')
    if (!ol || !li) return
    const arriba = li.offsetTop - ol.offsetTop
    if (arriba < ol.scrollTop || arriba + li.offsetHeight > ol.scrollTop + ol.clientHeight) {
      ol.scrollTo({ top: arriba - ol.clientHeight / 3, behavior: 'smooth' })
    }
  }, [actual.id, lista])

  return (
    <aside
      className="card flex min-h-0 flex-col overflow-hidden lg:sticky lg:top-20 lg:max-h-[calc(100vh-6rem)] lg:self-start"
      aria-label="Lista de reproducción"
    >
      <div className="border-b border-line px-4 py-3.5">
        <div className="flex items-center justify-between gap-3">
          <h2 className="flex items-center gap-2.5 font-mono text-[12px] font-semibold tracking-[0.14em] text-navy-dark">
            <span className="size-1.5 shrink-0 bg-rojo" aria-hidden />
            LISTA DE REPRODUCCIÓN
          </h2>
          <span className="font-mono text-[11px] text-ink-soft tnum">
            {posicion >= 0 ? posicion + 1 : '–'}/{lista.length}
          </span>
        </div>
        <div className="mt-2 flex items-center justify-between gap-3">
          <p className="text-xs text-ink-soft">
            {filtro === 'Todos' ? `STRaND-1 · ${total} ${total === 1 ? 'video' : 'videos'}` : `Filtro: ${filtro}`}
          </p>
          <label className="flex cursor-pointer items-center gap-2 text-xs text-ink-soft">
            <span>Continua</span>
            <button
              type="button"
              role="switch"
              aria-checked={continua}
              aria-label="Reproducción continua"
              onClick={() => onContinua(!continua)}
              className={`relative h-4 w-7 shrink-0 rounded-full border transition-colors ${
                continua ? 'border-rojo bg-rojo/30' : 'border-line-fuerte bg-transparent'
              }`}
            >
              <span
                className={`absolute top-1/2 size-2.5 -translate-y-1/2 rounded-full transition-all ${
                  continua ? 'left-3.5 bg-rojo' : 'left-0.5 bg-ink-mute'
                }`}
              />
            </button>
          </label>
        </div>
      </div>

      {lista.length === 0 ? (
        <div className="px-4 py-8 text-center">
          <p className="font-mono text-[11px] tracking-[0.12em] text-ink-mute">SIN TRANSMISIONES</p>
          <p className="mt-2 text-sm text-ink-soft">Todavía no hay videos en esta categoría.</p>
        </div>
      ) : (
        <ol ref={caja} className="desliza-fina max-h-[26rem] min-h-0 flex-1 overflow-y-auto py-1.5 lg:max-h-none">
          {lista.map((v, i) => {
            const activo = v.id === actual.id
            return (
              <li key={v.id} aria-current={activo ? 'true' : undefined}>
                <button
                  type="button"
                  onClick={() => onElegir(v)}
                  className={`group flex w-full gap-3 border-l-2 px-3 py-2 text-left transition-colors ${
                    activo ? 'border-rojo bg-blue-lighter' : 'border-transparent hover:bg-blue-lighter'
                  }`}
                >
                  <span className="w-5 shrink-0 pt-1 text-right font-mono text-[11px] text-ink-mute tnum">
                    {activo ? '▸' : i + 1}
                  </span>
                  <Miniatura
                    video={v}
                    fotograma={miniaturas.get(v.id)}
                    activo={activo}
                    reproduciendo={activo && reproduciendo}
                    compacta
                    className="w-32 shrink-0 sm:w-36"
                  />
                  <span className="min-w-0 flex-1 pt-0.5">
                    <span
                      className={`line-clamp-2 text-[13px] font-medium leading-snug ${
                        activo ? 'text-navy-dark' : 'text-ink group-hover:text-navy-dark'
                      }`}
                    >
                      {v.title}
                    </span>
                    <span className="mt-1 block font-mono text-[10.5px] tracking-[0.06em] text-ink-mute">
                      {codigo(v)} · {mmss(v.duration)}
                      {v.capitulos.length > 1 && ` · ${v.capitulos.length} cap.`}
                    </span>
                    <span className="mt-1 block text-[11px] text-ink-soft">
                      {activo ? (
                        <span className="text-rojo">{reproduciendo ? 'Reproduciendo' : 'En pausa'}</span>
                      ) : vistos.has(v.id) ? (
                        <span className="text-ok">✓ Visto</span>
                      ) : (
                        v.category
                      )}
                    </span>
                  </span>
                </button>
              </li>
            )
          })}
        </ol>
      )}
    </aside>
  )
}
