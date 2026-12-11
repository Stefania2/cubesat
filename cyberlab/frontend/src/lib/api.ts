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
  controlSim: (d: { factor?: number; pausada?: boolean }, entorno = 'OPERACIONES') =>
    pedir<{ factor: number; pausada: boolean }>(`/api/sim/control?entorno=${entorno}`, { method: 'POST', body: json(d) }),
  configuracion: (entorno = 'OPERACIONES') => pedir<ConfigSatelite>(`/api/sim/configuracion?entorno=${entorno}`),
  configurar: (d: { parametros?: Record<string, number>; umbrales?: Record<string, { aviso: number; critico: number }>; restaurar?: boolean },
    entorno = 'OPERACIONES') =>
    pedir<ConfigSatelite & { cambios: string[] }>(`/api/sim/configuracion?entorno=${entorno}`, { method: 'POST', body: json(d) }),

  conjuntos: () => pedir<Ficha[]>('/api/ciencia/conjuntos'),
  capa: (codigo: string) => pedir<GeoJSON.FeatureCollection>(`/api/ciencia/conjuntos/${codigo}/capa`),
  verificarOriginal: (codigo: string) => pedir<Verificacion>(`/api/ciencia/conjuntos/${codigo}/verificar`, { method: 'POST' }),

  red: () => pedir<EstadoRed>('/api/red/estado'),
  consecuencias: () => pedir<Consecuencias>('/api/red/consecuencias'),
  intento: (usuario: string, contrasena: string) => pedir<ResultadoAcceso>('/api/red/acceso/intento', { method: 'POST', body: json({ usuario, contrasena }) }),
  diccionario: (usuario: string) => pedir<(ResultadoAcceso & { probada: string })[]>('/api/red/acceso/diccionario', { method: 'POST', body: json({ usuario }) }),
  salirIncursion: () => pedir<unknown>('/api/red/acceso/salir', { method: 'POST' }),
  manipular: (grupo: string, campo: string, valor: number | string) => pedir<unknown>('/api/red/telemetria/manipular', { method: 'POST', body: json({ grupo, campo, valor }) }),
  limpiarManipulacion: () => pedir<unknown>('/api/red/telemetria/limpiar', { method: 'POST' }),
  exfiltrar: (codigo: string) => pedir<unknown>('/api/red/exfiltracion', { method: 'POST', body: json({ codigo }) }),
  consola: (linea: string) => pedir<AnalisisComando>('/api/red/consola', { method: 'POST', body: json({ linea }) }),
  interferir: (nivel_db: number, modo: string) => pedir<unknown>('/api/red/interferencia', { method: 'POST', body: json({ nivel_db, modo }) }),
  alterar: (codigo: string, tipo: string, recalcular_hash: boolean) =>
    pedir<{ detalle: string; hash_antes: string; hash_declarado_ahora: string }>('/api/red/integridad/alterar', { method: 'POST', body: json({ codigo, tipo, recalcular_hash }) }),
  verificarCopia: (codigo: string) => pedir<Verificacion>('/api/red/integridad/verificar', { method: 'POST', body: json({ codigo }) }),
  restablecerSandbox: () => pedir<unknown>('/api/red/restablecer', { method: 'POST' }),

  socResumen: () => pedir<SocResumen>('/api/soc/resumen'),
  socEventos: (q: { severidad_min?: string; entorno?: string; categoria?: string; desde_id?: number; limite?: number } = {}) =>
    pedir<SocEvento[]>('/api/soc/eventos?' + new URLSearchParams(Object.entries(q).filter(([, v]) => v !== undefined && v !== '').map(([k, v]) => [k, String(v)]))),
  socIncidentes: () => pedir<IncidenteResumen[]>('/api/soc/incidentes'),
  socIncidente: (id: number) => pedir<IncidenteDetalle>(`/api/soc/incidentes/${id}`),
  socEstado: (id: number, estado: string, nota?: string) => pedir<IncidenteResumen>(`/api/soc/incidentes/${id}/estado`, { method: 'POST', body: json({ estado, nota }) }),
  socNota: (id: number, texto: string) => pedir<unknown>(`/api/soc/incidentes/${id}/nota`, { method: 'POST', body: json({ texto }) }),
  socAcciones: () => pedir<Record<string, string>>('/api/soc/acciones'),
  socResponder: (accion: string, incidente_id?: number, objetivo?: string) =>
    pedir<Record<string, unknown>>('/api/soc/respuesta', { method: 'POST', body: json({ accion, incidente_id, objetivo }) }),
  socMarcador: () => pedir<Marcador[]>('/api/soc/marcador'),
}

export interface SocResumen {
  eventos_24h: number; por_severidad: Record<Severidad, number>; incidentes_activos: number
  incidentes_activos_por_severidad: Record<Severidad, number>; incidentes_por_estado: Record<string, number>
  accesos_fallidos: number; eventos_sospechosos: number; alertas_integridad: number; exfiltracion_bytes: number
  exfiltraciones: number; cambios_configuracion: number; actividad_usuarios: number; sesiones_activas: number
}
export interface SocEvento { id: number; ts: string; severidad: Severidad; categoria: string; entorno: string; actor: string | null; descripcion: string; incidente_id: number | null }
export interface IncidenteResumen {
  id: number; abierto: string; actualizado: string; escenario: string; nombre_escenario: string; titulo: string
  severidad: Severidad; estado: 'DETECTADO' | 'INVESTIGANDO' | 'CONTENIDO' | 'RESUELTO'; actor: string | null
  responsable: string | null; hechos: number; acciones: number; cerrado: string | null
}
export interface IncidenteDetalle extends Omit<IncidenteResumen, 'hechos'> {
  hechos: { ts: string; titulo: string; [k: string]: unknown }[]
  notas: { ts: string; autor: string; texto: string }[]
  acciones_realizadas: { ts: string; autor: string; accion: string; objetivo: string | null; resultado: Record<string, unknown> }[]
  eventos: SocEvento[]
  evidencia: Record<string, unknown>
}
export interface Marcador { escenario: string; nombre: string; ataques: number; detectados: number; contenidos: number; resueltos: number; mttd_s: number | null; mttr_s: number | null }

export interface Ficha {
  id: number; codigo: string; titulo: string; mision: string; capa: string
  clasificacion: 'PUBLICO' | 'INTERNO' | 'RESTRINGIDO' | 'CONFIDENCIAL'
  adquirido: string; sha256: string; entorno: string; bytes: number; elementos: number
  metadatos: { bbox: [number, number, number, number]; sensor: string; nivel: string; resolucion_m: number | null; orbita: number
    elevacion_solar_deg: number; nubosidad_pct: number; zona: string; crs: string; aviso: string; clases?: Record<string, string> }
  historial: { nivel: string; paso: string; fecha: string; operador: string }[]
  permisos?: { ver: boolean; descargar: boolean }
}
export interface Verificacion {
  codigo: string; entorno: string; hash_registrado: string | null; firma_registro_valida: boolean
  hash_declarado: string; hash_calculado: string; resultado: 'INTEGRO' | 'ALTERADO'; motivo: string; verificado: string
}
export interface ResultadoAcceso { usuario: string; resultado: 'RECHAZADO' | 'BLOQUEADA' | 'ACCESO CONCEDIDO'; motivo: string; intentos?: number; ts: string }
export interface AnalisisComando {
  linea: string; opcode: string | null; decision: 'ACEPTADO' | 'RECHAZADO' | 'CONTENIDO'; severidad: Severidad
  hallazgos: { regla: string; severidad: Severidad; descripcion: string }[]; respuesta: string; ts: string
}
export interface EstadoRed {
  incursion: { cuenta: string; desde: string } | null
  cuentas: { usuario: string; descripcion: string; intentos: number; bloqueada: boolean; revocada: boolean }[]
  diccionario: string[]
  conjuntos: Ficha[]
  exfiltraciones: { id: number; codigo: string; clasificacion: string; bytes_total: number; bytes: number; tasa_bps: number
    inicio: string; estado: 'EN_CURSO' | 'COMPLETADA' | 'BLOQUEADA'; detectada: boolean; incidente_id: number | null }[]
  manipulaciones: { grupo: string; campo: string; valor: number | string }[]
  interferencia: { nivel_db: number; modo: string }
  comandos: string[]
}
export interface Consecuencias {
  eventos: { id: number; ts: string; severidad: Severidad; categoria: string; descripcion: string; propio: boolean }[]
  incidentes: { id: number; abierto: string; escenario: string; titulo: string; severidad: Severidad; estado: string; propio: boolean; hechos: number }[]
}

export interface AlertaHist {
  id: number; ts: string; t_sim: string; subsistema: string; variable: string; nivel: 'AVISO' | 'CRITICO'
  valor: number; umbral: number; mensaje: string; activa: boolean; resuelta: string | null
}
export interface ComandoHist {
  id: number; ts: string; comando: string; estado: 'EN_COLA' | 'EJECUTADO' | 'RECHAZADO'
  resultado: string | null; ejecutado: string | null; autor: string | null
}
export type Procedencia = 'documentado' | 'deducido' | 'supuesto' | 'configurado'
export interface ConfigSatelite {
  entorno: string
  parametros: { clave: string; descripcion: string; unidad: string; base: number; procedencia_base: Procedencia; valor: number
    procedencia: Procedencia; min: number; max: number }[]
  umbrales: { clave: string; subsistema: string; variable: string; comparacion: '<' | '>'; unidad: string
    aviso_base: number; critico_base: number; aviso: number; critico: number; configurado: boolean }[]
}
export interface Parametros {
  parametros: { clave: string; valor: number | string; unidad: string; procedencia: Procedencia; fuente: string; descripcion: string }[]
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
