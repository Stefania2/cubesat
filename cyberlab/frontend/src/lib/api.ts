/** Cliente de la API del laboratorio. La sesión viaja en una cookie HttpOnly
 *  (el código de la página nunca ve el token); las peticiones que cambian
 *  estado llevan la cabecera propia que el backend exige contra CSRF. */

export type Rol = 'ADMINISTRATOR' | 'SATELLITE_OPERATOR' | 'RED_TEAM'
export type Severidad = 'INFO' | 'LOW' | 'MEDIUM' | 'HIGH' | 'CRITICAL'

export interface Usuario {
  id: number
  username: string
  nombre: string
  rol: Rol
  activo: boolean
  creado: string
  ultimo_acceso: string | null
  intentos_fallidos: number
  bloqueado_hasta: string | null
}
export interface Yo { usuario: Usuario; sesion_id: number; sesion_expira: string }
export interface SesionLab {
  id: number; usuario_id: number; username: string; rol: Rol; creada: string; expira: string
  ultima_actividad: string; ip: string | null; agente: string | null; revocada: boolean; motivo_cierre: string | null
}
export interface Acceso {
  id: number; ts: string; username_intentado: string; usuario_id: number | null; exito: boolean
  motivo: string; ip: string | null; agente: string | null
}
export interface Evento {
  id: number; ts: string; severidad: Severidad; categoria: string; entorno: string
  actor_id: number | null; descripcion: string; datos: Record<string, unknown> | null
}

export class ErrorApi extends Error {
  constructor(public estado: number, mensaje: string) { super(mensaje) }
}

async function pedir<T>(ruta: string, opciones: RequestInit = {}): Promise<T> {
  const metodo = (opciones.method ?? 'GET').toUpperCase()
  const r = await fetch(ruta, {
    ...opciones,
    credentials: 'same-origin',
    headers: {
      ...(opciones.body ? { 'Content-Type': 'application/json' } : {}),
      ...(metodo !== 'GET' ? { 'X-Lab-Solicitud': '1' } : {}),
      ...opciones.headers,
    },
  })
  if (r.status === 204) return undefined as T
  const cuerpo = await r.json().catch(() => null)
  if (!r.ok) {
    const d = cuerpo?.detail
    const mensaje = typeof d === 'string' ? d : Array.isArray(d) ? 'Datos no válidos.' : `Error ${r.status}`
    throw new ErrorApi(r.status, mensaje)
  }
  return cuerpo as T
}

const json = (body: unknown) => JSON.stringify(body)

export const api = {
  login: (username: string, contrasena: string) =>
    pedir<Yo>('/api/auth/login', { method: 'POST', body: json({ username, contrasena }) }),
  logout: () => pedir<void>('/api/auth/logout', { method: 'POST' }),
  yo: () => pedir<Yo>('/api/auth/yo'),
  misAccesos: () => pedir<Acceso[]>('/api/auth/mis-accesos'),

  usuarios: () => pedir<Usuario[]>('/api/admin/usuarios'),
  crearUsuario: (d: { username: string; nombre: string; rol: Rol; contrasena: string }) =>
    pedir<Usuario>('/api/admin/usuarios', { method: 'POST', body: json(d) }),
  cambiarUsuario: (id: number, d: Partial<{ nombre: string; rol: Rol; activo: boolean; contrasena: string; desbloquear: boolean }>) =>
    pedir<Usuario>(`/api/admin/usuarios/${id}`, { method: 'PATCH', body: json(d) }),
  sesiones: (activas = true) => pedir<SesionLab[]>(`/api/admin/sesiones?activas=${activas}`),
  revocarSesion: (id: number) => pedir<SesionLab>(`/api/admin/sesiones/${id}/revocar`, { method: 'POST' }),
  accesos: (soloFallidos = false) => pedir<Acceso[]>(`/api/admin/accesos?solo_fallidos=${soloFallidos}`),
  eventos: () => pedir<Evento[]>('/api/admin/eventos'),

  alertas: (soloActivas = false) => pedir<AlertaHist[]>(`/api/sim/alertas?solo_activas=${soloActivas}`),
  parametros: () => pedir<Parametros>('/api/sim/parametros'),
  comandos: () => pedir<{ catalogo: Record<string, string>; recientes: ComandoHist[] }>('/api/sim/comandos'),
  enviarComando: (comando: string) =>
    pedir<{ id: number; estado: string; nota: string }>('/api/sim/comandos', { method: 'POST', body: json({ comando }) }),
  controlSim: (d: { factor?: number; pausada?: boolean }) =>
    pedir<{ factor: number; pausada: boolean }>('/api/sim/control', { method: 'POST', body: json(d) }),
}

export interface AlertaHist {
  id: number; ts: string; t_sim: string; subsistema: string; variable: string; nivel: 'AVISO' | 'CRITICO'
  valor: number; umbral: number; mensaje: string; activa: boolean; resuelta: string | null
}
export interface ComandoHist {
  id: number; ts: string; comando: string; estado: 'EN_COLA' | 'EJECUTADO' | 'RECHAZADO'
  resultado: string | null; ejecutado: string | null; autor: string | null
}
export interface Parametros {
  parametros: { clave: string; valor: number | string; unidad: string; procedencia: 'documentado' | 'deducido' | 'supuesto'; fuente: string; descripcion: string }[]
  estaciones: { id: string; nombre: string; lat: number; lon: number }[]
  umbrales: { subsistema: string; variable: string; comparacion: string; aviso: number; critico: number; unidad: string }[]
}

export const ROLES: Record<Rol, { etiqueta: string; corta: string; color: string }> = {
  ADMINISTRATOR: { etiqueta: 'Administrator', corta: 'ADMIN', color: 'text-violeta border-violeta/40' },
  SATELLITE_OPERATOR: { etiqueta: 'Satellite Operator', corta: 'OPERATOR', color: 'text-ok border-ok/40' },
  RED_TEAM: { etiqueta: 'Attacker / Red Team', corta: 'RED TEAM', color: 'text-critico border-critico/40' },
}

export const fecha = (iso: string | null) =>
  iso ? new Date(iso).toLocaleString('es-ES', { dateStyle: 'short', timeStyle: 'medium' }) : '—'
