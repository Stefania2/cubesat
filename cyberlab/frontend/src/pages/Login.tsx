import { useState } from 'react'
import type { FormEvent } from 'react'
import { useNavigate } from 'react-router-dom'
import { ErrorApi } from '../lib/api'
import { INICIO_DE, useSesion } from '../lib/sesion'

function Orbita() {
  return (
    <svg viewBox="0 0 400 400" className="h-full w-full" aria-hidden>
      <defs>
        <radialGradient id="tierra" cx="40%" cy="35%">
          <stop offset="0%" stopColor="#1e3a8a" />
          <stop offset="100%" stopColor="#050912" />
        </radialGradient>
      </defs>
      <circle cx="200" cy="200" r="78" fill="url(#tierra)" stroke="rgb(96 165 250 / 0.35)" />
      <circle cx="200" cy="200" r="120" fill="none" stroke="rgb(96 165 250 / 0.12)" strokeDasharray="2 6" />
      <circle cx="200" cy="200" r="170" fill="none" stroke="rgb(96 165 250 / 0.08)" />
      <g className="orbita">
        <ellipse cx="200" cy="200" rx="150" ry="150" fill="none" stroke="rgb(52 211 153 / 0.35)" />
        <g transform="translate(350 200)">
          <rect x="-4" y="-7" width="8" height="14" fill="#cbd5e1" />
          <rect x="-16" y="-4" width="10" height="8" fill="#2563eb" />
          <rect x="6" y="-4" width="10" height="8" fill="#2563eb" />
          <circle r="16" fill="none" stroke="rgb(52 211 153 / 0.5)" className="pulso" />
        </g>
      </g>
    </svg>
  )
}

export function Login() {
  const { entrar } = useSesion()
  const navigate = useNavigate()
  const [usuario, setUsuario] = useState('')
  const [contrasena, setContrasena] = useState('')
  const [error, setError] = useState<string | null>(null)
  const [enviando, setEnviando] = useState(false)

  const enviar = async (e: FormEvent) => {
    e.preventDefault()
    setError(null)
    setEnviando(true)
    try {
      const r = await entrar(usuario, contrasena)
      navigate(INICIO_DE[r.usuario.rol], { replace: true })
    } catch (err) {
      setError(err instanceof ErrorApi ? err.message : 'No se pudo contactar con el servidor del laboratorio.')
      setContrasena('')
    } finally {
      setEnviando(false)
    }
  }

  return (
    <div className="rejilla grid min-h-svh lg:grid-cols-[1.1fr_1fr]">
      <section className="relative hidden flex-col justify-between overflow-hidden border-r border-borde p-10 lg:flex">
        <div className="flex items-center gap-3">
          <span className="size-2 rounded-full bg-ok pulso" />
          <span className="etiqueta">Ground segment · Virtual</span>
        </div>
        <div className="absolute inset-0 m-auto size-[520px] opacity-90"><Orbita /></div>
        <div className="relative">
          <p className="etiqueta mb-3">Digital Twin · Space Operations · Cybersecurity</p>
          <h1 className="text-5xl font-extrabold leading-[1.02] tracking-tight">
            STRaND-1<br /><span className="text-com">Cybersecurity Lab</span>
          </h1>
          <p className="mt-4 max-w-md text-sm leading-relaxed text-tenue">
            Laboratorio de operaciones satelitales y ciberseguridad sobre un gemelo virtual del CubeSat STRaND-1.
          </p>
        </div>
      </section>

      <section className="flex flex-col items-center justify-center p-6">
        <div className="w-full max-w-sm">
          <div className="mb-8 lg:hidden">
            <p className="etiqueta mb-2">STRaND-1</p>
            <h1 className="text-3xl font-extrabold tracking-tight">Cybersecurity <span className="text-com">Lab</span></h1>
          </div>

          <form onSubmit={enviar} className="panel p-6" noValidate>
            <div className="mb-6 flex items-center justify-between">
              <h2 className="text-lg font-semibold">Autenticación</h2>
              <span className="etiqueta">AUTH-01</span>
            </div>

            <label className="etiqueta mb-1.5 block" htmlFor="usuario">Usuario</label>
            <input id="usuario" className="campo mb-4" autoComplete="username" autoFocus value={usuario}
                   onChange={(e) => setUsuario(e.target.value)} required />

            <label className="etiqueta mb-1.5 block" htmlFor="contrasena">Contraseña</label>
            <input id="contrasena" type="password" className="campo" autoComplete="current-password" value={contrasena}
                   onChange={(e) => setContrasena(e.target.value)} required />

            {error && (
              <p role="alert" className="mt-4 rounded-md border border-critico/40 bg-critico/10 px-3 py-2 text-sm text-critico">
                {error}
              </p>
            )}

            <button type="submit" className="boton boton-primario mt-6 w-full py-2.5"
                    disabled={enviando || !usuario || !contrasena}>
              {enviando ? 'Verificando…' : 'Iniciar sesión'}
            </button>

            <p className="mt-5 text-xs leading-relaxed text-apagado">
              Cada intento queda registrado. Tras 5 fallos la cuenta se bloquea temporalmente.
            </p>
          </form>

          <div className="mt-5 flex gap-3 rounded-md border border-aviso/30 bg-aviso/5 p-3 text-xs leading-relaxed text-aviso">
            <span aria-hidden>⚠</span>
            <span>
              Entorno de simulación. Satélite, credenciales, datos y ataques son virtuales: nada se conecta con un
              satélite real ni transmite por radio.
            </span>
          </div>
        </div>
      </section>
    </div>
  )
}
