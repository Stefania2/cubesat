import { Suspense, lazy } from 'react'
import { Link } from 'react-router-dom'
import { frecuenciaMHz } from '../lib/format'
import type { Status } from '../lib/api'

/**
 * Portada: una sola pantalla, sin desplazamiento. Un STRaND-1 en 3D como
 * gancho visual, una frase y la entrada a la plataforma (/panel).
 * Las cifras llegan en vivo de /api/status; nada se escribe a mano.
 */

// three.js pesa: la escena se carga aparte para que el texto salga enseguida.
const SateliteHero = lazy(() => import('../components/SateliteHero').then((m) => ({ default: m.SateliteHero })))

// En es-ES los números de 4 cifras no llevan punto de miles (3049 junto a 36.641).
const miles = (v: number) => v.toLocaleString('es-ES', { useGrouping: 'always' } as unknown as Intl.NumberFormatOptions)

const BOTON = 'inline-flex items-center justify-center gap-2 rounded-md border px-5 py-2.5 text-sm font-medium tracking-wide transition-colors duration-200'

export function Landing({ status }: { status: Status | null }) {
  const cifras: [string, string][] = [
    [status ? miles(status.frames) : '—', 'mensajes recibidos'],
    [status ? miles(status.observaciones) : '—', 'pasos registrados'],
    [frecuenciaMHz(437_568_000), 'frecuencia de radio'],
  ]

  return (
    <section className="portada banda relative -my-8 h-[calc(100svh-4rem)] min-h-[34rem] overflow-hidden sm:-my-10">
      {/* Satélite: a la derecha en escritorio, arriba en móvil. */}
      <div className="absolute inset-x-0 top-0 h-[46%] lg:inset-y-0 lg:left-[38%] lg:right-0 lg:h-full" aria-hidden>
        <div className="portada-ondas">
          <span /><span /><span />
        </div>
        <Suspense fallback={null}>
          <SateliteHero />
        </Suspense>
      </div>

      {/* Velo para que el texto se lea sobre las estrellas. */}
      <div className="pointer-events-none absolute inset-0 bg-gradient-to-t from-canvas via-canvas/70 to-transparent lg:bg-gradient-to-r lg:from-canvas lg:via-canvas/80 lg:to-transparent" aria-hidden />

      <div className="relative mx-auto flex h-full max-w-[1400px] flex-col justify-end px-4 pb-8 sm:px-6 lg:justify-center lg:pb-0">
        <div className="max-w-xl portada-entrada">
          <span className="antetitulo mb-5">CubeSat 3U · NORAD {status?.norad_id ?? 39090}</span>
          <h1 className="text-[2.6rem] font-extrabold leading-[1.02] tracking-[-0.03em] text-navy-dark sm:text-6xl lg:text-7xl">
            Escuchando a <span className="text-rojo">STRaND-1</span>
          </h1>
          <p className="mt-5 max-w-md text-base leading-relaxed text-ink-soft sm:text-lg">
            Simulamos el enlace de radio de un satélite real con los mensajes que recibieron
            estaciones voluntarias de todo el mundo.
          </p>

          <dl className="mt-7 flex flex-wrap gap-x-8 gap-y-3">
            {cifras.map(([v, k]) => (
              <div key={k} className="flex flex-col-reverse">
                <dt className="text-xs text-ink-soft">{k}</dt>
                <dd className="font-mono text-xl font-semibold text-navy-dark sm:text-2xl">{v}</dd>
              </div>
            ))}
          </dl>

          <div className="mt-8 flex flex-wrap gap-3">
            <Link to="/panel" className={`${BOTON} enlace-flecha border-rojo-cta bg-rojo-cta font-semibold text-white hover:border-rojo-cta-hover hover:bg-rojo-cta-hover`}>
              Entrar a la plataforma <span className="flecha" aria-hidden>→</span>
            </Link>
            <Link to="/tutorial" className={`${BOTON} border-line-fuerte bg-canvas/40 text-navy-dark backdrop-blur hover:border-navy-dark`}>
              <svg width="11" height="11" viewBox="0 0 12 12" aria-hidden><path d="M3 1.5v9l7.5-4.5z" fill="currentColor" /></svg>
              Ver tutorial
            </Link>
          </div>
        </div>

        <p className="absolute bottom-5 left-4 hidden font-mono text-[11px] tracking-[0.06em] text-ink-mute sm:left-6 lg:block">
          Proyecto de grado · Ingeniería Electrónica · UNAD — Mayelin Stefania Aguilar Vásquez
        </p>
      </div>
    </section>
  )
}
