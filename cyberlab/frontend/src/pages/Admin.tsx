import { useCallback, useEffect, useState } from 'react'
import type { FormEvent } from 'react'
import { api, ErrorApi, fecha, ROLES } from '../lib/api'
import type { Acceso, Evento, Rol, SesionLab, Usuario } from '../lib/api'
import { useSesion } from '../lib/sesion'
import { InsigniaRol } from '../components/Consola'
import { ConfigSatelite } from '../components/ConfigSatelite'
import { Aviso, Cabecera, Estado, InsigniaSeveridad, Vacio } from '../components/ui'

type Pestana = 'usuarios' | 'sesiones' | 'accesos' | 'eventos' | 'satelite'
const PESTANAS: [Pestana, string][] = [
  ['usuarios', 'Usuarios'], ['sesiones', 'Sesiones'], ['accesos', 'Historial de accesos'], ['eventos', 'Registro de seguridad'],
  ['satelite', 'Satélite virtual'],
]

const msg = (e: unknown) => (e instanceof ErrorApi ? e.message : 'Error de conexión.')

function NuevoUsuario({ alCrear }: { alCrear: () => void }) {
  const [d, setD] = useState({ username: '', nombre: '', rol: 'SATELLITE_OPERATOR' as Rol, contrasena: '' })
  const [error, setError] = useState<string | null>(null)
  const enviar = async (e: FormEvent) => {
    e.preventDefault()
    setError(null)
    try {
      await api.crearUsuario(d)
      setD({ username: '', nombre: '', rol: 'SATELLITE_OPERATOR', contrasena: '' })
      alCrear()
    } catch (err) { setError(msg(err)) }
  }
  return (
    <form onSubmit={enviar} className="panel mb-4 grid gap-3 p-4 md:grid-cols-[1fr_1.4fr_1fr_1.2fr_auto] md:items-end">
      <label className="block"><span className="etiqueta mb-1 block">Usuario</span>
        <input className="campo" value={d.username} placeholder="minúsculas" onChange={(e) => setD({ ...d, username: e.target.value.toLowerCase() })} required /></label>
      <label className="block"><span className="etiqueta mb-1 block">Nombre</span>
        <input className="campo" value={d.nombre} onChange={(e) => setD({ ...d, nombre: e.target.value })} required /></label>
      <label className="block"><span className="etiqueta mb-1 block">Perfil</span>
        <select className="campo" value={d.rol} onChange={(e) => setD({ ...d, rol: e.target.value as Rol })}>
          {(Object.keys(ROLES) as Rol[]).map((r) => <option key={r} value={r}>{ROLES[r].etiqueta}</option>)}
        </select></label>
      <label className="block"><span className="etiqueta mb-1 block">Contraseña inicial</span>
        <input className="campo" type="password" autoComplete="new-password" value={d.contrasena} onChange={(e) => setD({ ...d, contrasena: e.target.value })} required /></label>
      <button className="boton boton-primario" disabled={!d.username || !d.nombre || !d.contrasena}>Crear cuenta</button>
      <p className="text-xs text-apagado md:col-span-5">Mínimo 10 caracteres con mayúsculas, minúsculas y números.</p>
      {error && <div className="md:col-span-5"><Aviso>{error}</Aviso></div>}
    </form>
  )
}

function Usuarios() {
  const { yo } = useSesion()
  const [lista, setLista] = useState<Usuario[] | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [nuevo, setNuevo] = useState(false)
  const cargar = useCallback(() => api.usuarios().then(setLista).catch((e) => setError(msg(e))), [])
  useEffect(() => { cargar() }, [cargar])

  const cambiar = async (u: Usuario, d: Parameters<typeof api.cambiarUsuario>[1], confirmar?: string) => {
    if (confirmar && !window.confirm(confirmar)) return
    setError(null)
    try { await api.cambiarUsuario(u.id, d); cargar() } catch (e) { setError(msg(e)) }
  }
  const restablecer = (u: Usuario) => {
    const c = window.prompt(`Nueva contraseña para ${u.username} (cierra sus sesiones):`)
    if (c) cambiar(u, { contrasena: c })
  }

  return (
    <>
      <div className="mb-4 flex justify-end">
        <button className="boton" onClick={() => setNuevo((v) => !v)}>{nuevo ? 'Cancelar' : '+ Nueva cuenta'}</button>
      </div>
      {nuevo && <NuevoUsuario alCrear={() => { setNuevo(false); cargar() }} />}
      {error && <div className="mb-4"><Aviso>{error}</Aviso></div>}
      <div className="panel overflow-x-auto">
        <table className="tabla">
          <thead><tr><th>Usuario</th><th>Perfil</th><th>Estado</th><th>Último acceso</th><th>Fallos</th><th className="text-right">Acciones</th></tr></thead>
          <tbody>
            {lista?.map((u) => {
              const bloqueado = !!u.bloqueado_hasta && new Date(u.bloqueado_hasta) > new Date()
              const yoMismo = u.id === yo?.usuario.id
              return (
                <tr key={u.id}>
                  <td><div className="font-medium">{u.username}{yoMismo && <span className="ml-2 text-xs text-apagado">(tú)</span>}</div>
                    <div className="text-xs text-apagado">{u.nombre}</div></td>
                  <td>
                    <select className="campo w-auto py-1 text-xs" value={u.rol} disabled={yoMismo}
                            onChange={(e) => cambiar(u, { rol: e.target.value as Rol }, `¿Cambiar el perfil de ${u.username}? Se cerrarán sus sesiones.`)}>
                      {(Object.keys(ROLES) as Rol[]).map((r) => <option key={r} value={r}>{ROLES[r].etiqueta}</option>)}
                    </select>
                  </td>
                  <td>{bloqueado ? <span className="text-xs text-aviso">Bloqueada</span> : <Estado ok={u.activo} si="Activa" no="Desactivada" />}</td>
                  <td className="font-mono text-xs text-tenue">{fecha(u.ultimo_acceso)}</td>
                  <td className="font-mono text-xs">{u.intentos_fallidos}</td>
                  <td className="whitespace-nowrap text-right">
                    <div className="inline-flex gap-2">
                      {(bloqueado || u.intentos_fallidos > 0) && <button className="boton px-2 py-1 text-xs" onClick={() => cambiar(u, { desbloquear: true })}>Desbloquear</button>}
                      <button className="boton px-2 py-1 text-xs" onClick={() => restablecer(u)}>Contraseña</button>
                      {!yoMismo && (u.activo
                        ? <button className="boton boton-peligro px-2 py-1 text-xs" onClick={() => cambiar(u, { activo: false }, `¿Desactivar ${u.username}? Se cerrarán sus sesiones.`)}>Desactivar</button>
                        : <button className="boton px-2 py-1 text-xs" onClick={() => cambiar(u, { activo: true })}>Activar</button>)}
                    </div>
                  </td>
                </tr>
              )
            })}
          </tbody>
        </table>
        {lista?.length === 0 && <Vacio texto="Sin cuentas." />}
      </div>
    </>
  )
}

function Sesiones() {
  const { yo } = useSesion()
  const [activas, setActivas] = useState(true)
  const [lista, setLista] = useState<SesionLab[] | null>(null)
  const [error, setError] = useState<string | null>(null)
  const cargar = useCallback(() => api.sesiones(activas).then(setLista).catch((e) => setError(msg(e))), [activas])
  useEffect(() => { cargar() }, [cargar])
  const revocar = async (s: SesionLab) => {
    if (!window.confirm(`¿Revocar la sesión #${s.id} de ${s.username}?`)) return
    try { await api.revocarSesion(s.id); cargar() } catch (e) { setError(msg(e)) }
  }
  return (
    <>
      <label className="mb-4 flex items-center gap-2 text-sm text-tenue">
        <input type="checkbox" checked={activas} onChange={(e) => setActivas(e.target.checked)} /> Solo sesiones activas
      </label>
      {error && <div className="mb-4"><Aviso>{error}</Aviso></div>}
      <div className="panel overflow-x-auto">
        <table className="tabla">
          <thead><tr><th>#</th><th>Usuario</th><th>Inicio</th><th>Última actividad</th><th>Caduca</th><th>IP</th><th>Estado</th><th /></tr></thead>
          <tbody>
            {lista?.map((s) => (
              <tr key={s.id}>
                <td className="font-mono text-xs">{s.id}</td>
                <td><span className="mr-2">{s.username}</span><InsigniaRol rol={s.rol} /></td>
                <td className="font-mono text-xs text-tenue">{fecha(s.creada)}</td>
                <td className="font-mono text-xs text-tenue">{fecha(s.ultima_actividad)}</td>
                <td className="font-mono text-xs text-tenue">{fecha(s.expira)}</td>
                <td className="font-mono text-xs">{s.ip ?? '—'}</td>
                <td>{s.revocada ? <span className="text-xs text-apagado">Cerrada · {s.motivo_cierre}</span> : <Estado ok si="Activa" no="" />}</td>
                <td className="text-right">
                  {!s.revocada && s.id !== yo?.sesion_id && <button className="boton boton-peligro px-2 py-1 text-xs" onClick={() => revocar(s)}>Revocar</button>}
                  {s.id === yo?.sesion_id && <span className="text-xs text-apagado">esta sesión</span>}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
        {lista?.length === 0 && <Vacio texto="No hay sesiones." />}
      </div>
    </>
  )
}

export function TablaAccesos({ lista }: { lista: Acceso[] | null }) {
  return (
    <div className="panel overflow-x-auto">
      <table className="tabla">
        <thead><tr><th>Fecha</th><th>Usuario</th><th>Resultado</th><th>Motivo</th><th>IP</th><th>Navegador</th></tr></thead>
        <tbody>
          {lista?.map((a) => (
            <tr key={a.id}>
              <td className="font-mono text-xs text-tenue">{fecha(a.ts)}</td>
              <td>{a.username_intentado}</td>
              <td><Estado ok={a.exito} si="Éxito" no="Fallido" /></td>
              <td className="font-mono text-xs">{a.motivo}</td>
              <td className="font-mono text-xs">{a.ip ?? '—'}</td>
              <td className="max-w-[16rem] truncate text-xs text-apagado" title={a.agente ?? ''}>{a.agente || '—'}</td>
            </tr>
          ))}
        </tbody>
      </table>
      {lista?.length === 0 && <Vacio texto="Sin accesos registrados." />}
    </div>
  )
}

function Accesos() {
  const [fallidos, setFallidos] = useState(false)
  const [lista, setLista] = useState<Acceso[] | null>(null)
  useEffect(() => { api.accesos(fallidos).then(setLista).catch(() => setLista([])) }, [fallidos])
  return (
    <>
      <label className="mb-4 flex items-center gap-2 text-sm text-tenue">
        <input type="checkbox" checked={fallidos} onChange={(e) => setFallidos(e.target.checked)} /> Solo intentos fallidos
      </label>
      <TablaAccesos lista={lista} />
    </>
  )
}

function Eventos() {
  const [lista, setLista] = useState<Evento[] | null>(null)
  useEffect(() => { api.eventos().then(setLista).catch(() => setLista([])) }, [])
  return (
    <div className="panel overflow-x-auto">
      <table className="tabla">
        <thead><tr><th>Fecha</th><th>Severidad</th><th>Categoría</th><th>Entorno</th><th>Descripción</th></tr></thead>
        <tbody>
          {lista?.map((e) => (
            <tr key={e.id}>
              <td className="whitespace-nowrap font-mono text-xs text-tenue">{fecha(e.ts)}</td>
              <td><InsigniaSeveridad s={e.severidad} /></td>
              <td className="font-mono text-xs">{e.categoria}</td>
              <td className="font-mono text-[11px] text-apagado">{e.entorno}</td>
              <td className="text-sm">{e.descripcion}</td>
            </tr>
          ))}
        </tbody>
      </table>
      {lista?.length === 0 && <Vacio texto="Sin eventos." />}
    </div>
  )
}

export function Admin() {
  const [p, setP] = useState<Pestana>('usuarios')
  return (
    <>
      <Cabecera codigo="ADM · fase 1" titulo="Administración del laboratorio">
        Cuentas y perfiles, sesiones abiertas, historial de accesos, registro de seguridad y configuración del satélite virtual.
      </Cabecera>
      <div role="tablist" className="mb-5 flex flex-wrap gap-1 border-b border-borde">
        {PESTANAS.map(([id, t]) => (
          <button key={id} role="tab" aria-selected={p === id} onClick={() => setP(id)}
                  className={`-mb-px border-b-2 px-3 py-2 text-sm font-medium transition-colors ${p === id ? 'border-com text-texto' : 'border-transparent text-tenue hover:text-texto'}`}>
            {t}
          </button>
        ))}
      </div>
      {p === 'usuarios' && <Usuarios />}
      {p === 'sesiones' && <Sesiones />}
      {p === 'accesos' && <Accesos />}
      {p === 'eventos' && <Eventos />}
      {p === 'satelite' && <ConfigSatelite />}
    </>
  )
}
