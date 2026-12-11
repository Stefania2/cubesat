import { useEffect, useState } from 'react'
import { api, fecha, ROLES } from '../lib/api'
import type { Acceso } from '../lib/api'
import { useSesion } from '../lib/sesion'
import { InsigniaRol } from '../components/Consola'
import { Cabecera } from '../components/ui'
import { TablaAccesos } from './Admin'

export function Cuenta() {
  const { yo } = useSesion()
  const [accesos, setAccesos] = useState<Acceso[] | null>(null)
  useEffect(() => { api.misAccesos().then(setAccesos).catch(() => setAccesos([])) }, [])
  if (!yo) return null
  const u = yo.usuario
  const datos: [string, React.ReactNode][] = [
    ['Usuario', u.username],
    ['Nombre', u.nombre],
    ['Perfil', <span className="inline-flex items-center gap-2"><InsigniaRol rol={u.rol} />{ROLES[u.rol].etiqueta}</span>],
    ['Sesión', `#${yo.sesion_id}`],
    ['La sesión caduca', fecha(yo.sesion_expira)],
    ['Cuenta creada', fecha(u.creado)],
  ]
  return (
    <>
      <Cabecera codigo="USR" titulo="Mi cuenta">Tu sesión actual y los últimos intentos de acceso a tu cuenta.</Cabecera>
      <dl className="panel mb-6 grid gap-x-8 gap-y-3 p-5 sm:grid-cols-2 lg:grid-cols-3">
        {datos.map(([k, v]) => (
          <div key={k}><dt className="etiqueta mb-1">{k}</dt><dd className="text-sm">{v}</dd></div>
        ))}
      </dl>
      <h2 className="etiqueta mb-3">Historial de accesos</h2>
      <TablaAccesos lista={accesos} />
    </>
  )
}
