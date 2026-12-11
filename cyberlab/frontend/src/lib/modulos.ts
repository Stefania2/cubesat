import type { Rol } from './api'

/** Árbol de módulos del laboratorio, con los perfiles que pueden verlo y la
 *  fase en que se construye. El backend aplica los mismos permisos: ocultar un
 *  enlace aquí es comodidad, no seguridad. */
export interface Modulo {
  ruta: string
  titulo: string
  codigo: string
  roles: Rol[]
  fase: number
  hijos: string[]
  descripcion: string
}

const TODOS: Rol[] = ['ADMINISTRATOR', 'SATELLITE_OPERATOR', 'RED_TEAM']
const AZUL: Rol[] = ['ADMINISTRATOR', 'SATELLITE_OPERATOR']

export const MODULOS: Modulo[] = [
  {
    ruta: '/mision', titulo: 'Mission Control', codigo: 'MCC', roles: AZUL, fase: 2,
    hijos: ['Satellite 3D', 'Orbital Simulation', 'System Status'],
    descripcion: 'Satélite virtual en 3D, órbita simulada e indicadores dinámicos del motor de simulación.',
  },
  {
    ruta: '/telemetria', titulo: 'Telemetry', codigo: 'TLM', roles: AZUL, fase: 2,
    hijos: ['EPS', 'COMMS', 'OBC', 'ADCS', 'THERMAL'],
    descripcion: 'Diagnóstico por subsistema con gráficas temporales, histórico y alertas.',
  },
  {
    ruta: '/ciencia', titulo: 'Scientific Data Center', codigo: 'SDC', roles: AZUL, fase: 3,
    hijos: ['City Mapping · Guildford', 'Observation Data', 'Data Protection'],
    descripcion: 'Conjuntos de observación sintéticos con metadatos, integridad y control de acceso.',
  },
  {
    ruta: '/ataque', titulo: 'Cybersecurity Lab', codigo: 'RED', roles: ['ADMINISTRATOR', 'RED_TEAM'], fase: 3,
    hijos: ['Unauthorized Access', 'Telemetry Manipulation', 'Data Exfiltration', 'Command Injection',
      'Communication Interference', 'Data Integrity Attack'],
    descripcion: 'Seis escenarios de ataque sobre una copia aislada (sandbox) del satélite virtual.',
  },
  {
    ruta: '/soc', titulo: 'Security Operations Center', codigo: 'SOC', roles: AZUL, fase: 4,
    hijos: ['Red Team', 'Blue Team', 'Incident Timeline', 'Security Reports'],
    descripcion: 'Detección, investigación y respuesta a incidentes; restauración del estado original.',
  },
  {
    ruta: '/admin', titulo: 'Administración', codigo: 'ADM', roles: ['ADMINISTRATOR'], fase: 1,
    hijos: ['Usuarios', 'Sesiones', 'Historial de accesos', 'Registro de seguridad', 'Satélite virtual'],
    descripcion: 'Cuentas y roles, sesiones activas, accesos, auditoría y configuración del satélite virtual.',
  },
  {
    ruta: '/cuenta', titulo: 'Mi cuenta', codigo: 'USR', roles: TODOS, fase: 1,
    hijos: [], descripcion: 'Tu sesión y tu historial de accesos.',
  },
]

export const modulosDe = (rol: Rol) => MODULOS.filter((m) => m.roles.includes(rol))
