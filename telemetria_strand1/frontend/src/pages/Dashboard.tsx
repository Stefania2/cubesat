import { Suspense, lazy, useEffect } from 'react'
import type { ReactNode } from 'react'
import { useLocation } from 'react-router-dom'
import { FichaSatelite, Hero } from '../components/Hero'
import { Skeleton } from '../components/ui'
import type { Status } from '../lib/api'

/* ── Página ───────────────────────────────────────────────────────────────── */

// El gemelo y la salud arrastran three.js y bastante código: se cargan en
// diferido para que la cabecera del inicio aparezca enseguida.
const GemeloDigital = lazy(() =>
  import('./GemeloDigital').then((m) => ({ default: m.GemeloDigital })),
)
const Salud = lazy(() => import('./Salud').then((m) => ({ default: m.Salud })))

function Bloque({ id, titulo, children, intro }: { id: string; titulo?: string; intro?: string; children: ReactNode }) {
  return (
    <section id={id} className="mb-12 scroll-mt-20" aria-label={titulo ? undefined : 'Gemelo digital'}>
      {titulo && <h2 className="text-xl font-semibold tracking-tight text-navy-dark sm:text-2xl">{titulo}</h2>}
      {intro && <p className="mb-5 mt-1.5 max-w-3xl text-sm text-ink-soft">{intro}</p>}
      <Suspense fallback={<Skeleton className="h-96" />}>{children}</Suspense>
    </section>
  )
}

export function Dashboard({ status }: { status: Status | null }) {
  const { hash } = useLocation()

  // /gemelo y /salud redirigen aquí con #gemelo o #salud.
  useEffect(() => {
    if (!hash) return
    const t = window.setTimeout(() => document.querySelector(hash)?.scrollIntoView({ behavior: 'smooth' }), 400)
    return () => window.clearTimeout(t)
  }, [hash])

  return (
    <>
      <Hero status={status} />

      <Bloque id="gemelo">
        <GemeloDigital lateral={<FichaSatelite status={status} />} />
      </Bloque>

      <Bloque
        id="salud"
        titulo="Salud y supervisión del satélite"
        intro="Aquí se revisa, parte por parte, si el satélite funcionaba bien: su energía, su temperatura, sus comunicaciones, su computador y su orientación. Cada dato dice de dónde sale y qué significa."
      >
        <Salud embebido />
      </Bloque>
    </>
  )
}
