import { useCallback, useEffect, useMemo, useState } from 'react'
import type { ReactNode } from 'react'
import { api, ErrorApi, fecha } from '../lib/api'
import type { IncidenteDetalle, IncidenteResumen, Marcador, Severidad, SocEvento, SocResumen } from '../lib/api'
import { useSesion } from '../lib/sesion'
import { Aviso, Cabecera, InsigniaSeveridad } from '../components/ui'

type Pestana = 'blue' | 'timeline' | 'red' | 'eventos' | 'informes'
const PESTANAS: [Pestana, string][] = [
  ['blue', 'Blue Team'], ['timeline', 'Incident Timeline'], ['red', 'Red Team'], ['eventos', 'Consola de eventos'], ['informes', 'Security Reports'],
]
const SEV: Severidad[] = ['INFO', 'LOW', 'MEDIUM', 'HIGH', 'CRITICAL']
const COLOR_SEV: Record<Severidad, string> = { INFO: '#60a5fa', LOW: '#34d399', MEDIUM: '#fbbf24', HIGH: '#fb923c', CRITICAL: '#f87171' }
const ESTADOS = ['DETECTADO', 'INVESTIGANDO', 'CONTENIDO', 'RESUELTO'] as const
const TONO_ESTADO: Record<string, string> = { DETECTADO: 'text-critico', INVESTIGANDO: 'text-aviso', CONTENIDO: 'text-com', RESUELTO: 'text-ok' }
const ESCENARIOS = ['acceso', 'telemetria', 'exfiltracion', 'inyeccion', 'interferencia', 'integridad']
const NOMBRE: Record<string, string> = { acceso: 'Acceso', telemetria: 'Telemetría', exfiltracion: 'Exfiltración', inyeccion: 'Inyección', interferencia: 'Interferencia', integridad: 'Integridad' }
const msg = (e: unknown) => (e instanceof ErrorApi ? e.message : 'Error de conexión.')
const dur = (s: number | null) => (s === null ? '—' : s < 90 ? `${s.toFixed(0)} s` : `${(s / 60).toFixed(1)} min`)

// Respuestas recomendadas para cada escenario; «obj» indica que la acción necesita un objetivo.
const RECOMENDADAS: Record<string, { accion: string; obj?: 'cuenta' | 'conjunto' }[]> = {
  acceso: [{ accion: 'cerrar_incursion' }, { accion: 'revocar_credencial', obj: 'cuenta' }, { accion: 'bloquear_usuario' }],
  telemetria: [{ accion: 'purgar_manipulacion' }, { accion: 'restaurar_satelite' }, { accion: 'bloquear_usuario' }],
  exfiltracion: [{ accion: 'bloquear_exfiltracion' }, { accion: 'cerrar_incursion' }, { accion: 'revocar_credencial', obj: 'cuenta' }],
  inyeccion: [{ accion: 'cerrar_incursion' }, { accion: 'revocar_credencial', obj: 'cuenta' }, { accion: 'bloquear_usuario' }],
  interferencia: [{ accion: 'mitigar_interferencia' }, { accion: 'restaurar_satelite' }],
  integridad: [{ accion: 'verificar_integridad' }, { accion: 'restaurar_conjunto', obj: 'conjunto' }],
}
const CUENTAS = ['gs-mant', 'gs-operador', 'gs-admin']
/** Categorías de evento del atacante por escenario (igual que `soc.CATEGORIAS` del backend). */
const CATEGORIAS: Record<string, string[]> = {
  acceso: ['login_virtual_fallido', 'identidad_desconocida', 'acceso_cuenta_bloqueada', 'login_virtual', 'credencial_revocada'],
  telemetria: ['escritura_telemetria'], exfiltracion: ['transferencia_saliente', 'exfiltracion_sin_acceso'],
  inyeccion: ['comando_malformado', 'comando_desconocido', 'comando_rechazado', 'comando_sin_sesion', 'comando_incursion', 'comando_inyectado', 'comando_privilegiado'],
  interferencia: ['ruido_rf'], integridad: ['escritura_datos'],
}
const CONJUNTOS = ['SDC-GLD-001', 'SDC-GLD-002', 'SDC-GLD-003', 'SDC-GLD-004', 'SDC-GLD-005']

function Kpi({ k, v, tono = 'text-texto', detalle }: { k: string; v: ReactNode; tono?: string; detalle?: ReactNode }) {
  return (
    <div className="panel px-4 py-3">
      <div className="etiqueta text-[10px]">{k}</div>
      <div className={`mt-1 font-mono text-2xl font-semibold ${tono}`}>{v}</div>
      {detalle && <div className="mt-1 text-[11px] text-apagado">{detalle}</div>}
    </div>
  )
}

function Kpis({ r }: { r: SocResumen }) {
  const crit = r.incidentes_activos_por_severidad.CRITICAL
  return (
    <div className="mb-4 grid grid-cols-2 gap-2 md:grid-cols-4 xl:grid-cols-8">
      <Kpi k="Incidentes activos" v={r.incidentes_activos} tono={crit ? 'text-critico' : r.incidentes_activos ? 'text-aviso' : 'text-ok'}
           detalle={`${crit} críticos · ${r.incidentes_activos_por_severidad.HIGH} altos`} />
      <Kpi k="Accesos fallidos" v={r.accesos_fallidos} tono={r.accesos_fallidos ? 'text-aviso' : 'text-texto'} detalle="últimas 24 h" />
      <Kpi k="Eventos sospechosos" v={r.eventos_sospechosos} detalle="MEDIUM o superior" />
      <Kpi k="Alertas de integridad" v={r.alertas_integridad} tono={r.alertas_integridad ? 'text-critico' : 'text-texto'} />
      <Kpi k="Extracción simulada" v={`${(r.exfiltracion_bytes / 1024).toFixed(0)} KiB`} tono={r.exfiltracion_bytes ? 'text-critico' : 'text-texto'} detalle={`${r.exfiltraciones} transferencias`} />
      <Kpi k="Cambios de config." v={r.cambios_configuracion} />
      <Kpi k="Actividad de usuarios" v={r.actividad_usuarios} detalle="inicios y cierres de sesión" />
      <Kpi k="Sesiones activas" v={r.sesiones_activas} />
      <div className="panel col-span-2 px-4 py-3 md:col-span-4 xl:col-span-8">
        <div className="etiqueta mb-2 text-[10px]">Eventos por severidad · 24 h ({r.eventos_24h})</div>
        <div className="flex h-3 overflow-hidden rounded">
          {SEV.map((s) => r.por_severidad[s] > 0 && (
            <div key={s} title={`${s}: ${r.por_severidad[s]}`} style={{ width: `${(100 * r.por_severidad[s]) / Math.max(1, r.eventos_24h)}%`, background: COLOR_SEV[s] }} />
          ))}
        </div>
        <div className="mt-2 flex flex-wrap gap-4 font-mono text-[10.5px] text-tenue">
          {SEV.map((s) => <span key={s} className="flex items-center gap-1.5"><span className="size-2 rounded-sm" style={{ background: COLOR_SEV[s] }} />{s} {r.por_severidad[s]}</span>)}
        </div>
      </div>
    </div>
  )
}

/* ── Blue Team ─────────────────────────────────────────────────────────── */
function Evidencia({ e }: { e: Record<string, unknown> }) {
  const entradas = Object.entries(e)
  if (!entradas.length) return <p className="text-xs text-apagado">Sin evidencia adicional.</p>
  return (
    <div className="space-y-2 text-xs">
      {entradas.map(([k, v]) => (
        <div key={k}>
          <div className="etiqueta mb-1 text-[10px]">{k.replace(/_/g, ' ')}</div>
          {Array.isArray(v) ? (
            v.length === 0 ? <span className="text-apagado">ninguno</span> :
              <ul className="space-y-0.5 font-mono text-[11px]">{v.map((x, i) => <li key={i}>{typeof x === 'object' ? Object.entries(x as object).map(([a, b]) => `${a}: ${b}`).join(' · ') : String(x)}</li>)}</ul>
          ) : v && typeof v === 'object' ? (
            <div className="font-mono text-[11px]">{Object.entries(v as object).map(([a, b]) => `${a}: ${b ?? '—'}`).join(' · ')}</div>
          ) : <span className="font-mono text-[11px]">{v === null ? 'ninguna' : String(v)}</span>}
        </div>
      ))}
    </div>
  )
}

function Detalle({ id, acciones, alCambiar }: { id: number; acciones: Record<string, string>; alCambiar: () => void }) {
  const { yo } = useSesion()
  const [d, setD] = useState<IncidenteDetalle | null>(null)
  const [nota, setNota] = useState('')
  const [obj, setObj] = useState<Record<string, string>>({ cuenta: 'gs-mant', conjunto: 'SDC-GLD-002' })
  const [aviso, setAviso] = useState<{ t: 'ok' | 'error'; m: string } | null>(null)
  const cargar = useCallback(() => api.socIncidente(id).then(setD).catch(() => {}), [id])
  useEffect(() => { setAviso(null); cargar(); const t = window.setInterval(cargar, 4000); return () => window.clearInterval(t) }, [cargar])
  if (!d) return <div className="panel p-6 text-sm text-apagado">Cargando…</div>

  /** Ejecuta una operación; puede devolver su propio aviso (texto y tono). */
  const hacer = async (f: () => Promise<unknown>, ok: string) => {
    setAviso(null)
    try {
      const r = await f()
      setAviso(r && typeof r === 'object' && 'm' in r ? (r as { t: 'ok' | 'error'; m: string }) : { t: 'ok', m: ok })
      cargar(); alCambiar()
    } catch (e) { setAviso({ t: 'error', m: msg(e) }) }
  }
  const responder = (accion: string, o?: 'cuenta' | 'conjunto') =>
    hacer(async () => {
      const r = await api.socResponder(accion, d.id, o ? obj[o] : undefined)
      if (accion === 'verificar_integridad') {
        const malos = (r.resultados as { codigo: string; resultado: string }[]).filter((x) => x.resultado !== 'INTEGRO').map((x) => x.codigo)
        return malos.length
          ? { t: 'error' as const, m: `Copias alteradas: ${malos.join(', ')}. Restáuralas desde el original.` }
          : { t: 'ok' as const, m: 'Todas las copias del sandbox están íntegras.' }
      }
    }, `${acciones[accion]}: hecho.`)

  return (
    <div className="panel p-4">
      <div className="flex flex-wrap items-center gap-2">
        <InsigniaSeveridad s={d.severidad} />
        <span className="font-mono text-xs text-apagado">#{d.id} · {d.nombre_escenario}</span>
        <a className="boton ml-auto px-2 py-1 text-xs" href={`/api/soc/incidentes/${d.id}/informe`} download>Informe .md</a>
      </div>
      <h2 className="mt-2 text-lg font-semibold">{d.titulo}</h2>
      <p className="mt-1 text-xs text-tenue">Abierto {fecha(d.abierto)} · actor {d.actor ?? 'desconocido'} · responsable {d.responsable ?? 'sin asignar'}</p>

      {/* Estado */}
      <ol className="mt-4 grid grid-cols-4 gap-1">
        {ESTADOS.map((e, i) => {
          const actual = ESTADOS.indexOf(d.estado)
          return (
            <li key={e}>
              <button className={`w-full rounded border px-1 py-1.5 font-mono text-[10px] tracking-[0.06em] ${i === actual ? `border-current ${TONO_ESTADO[e]} bg-white/5` : i < actual ? 'border-borde text-tenue' : 'border-borde text-apagado hover:border-borde-fuerte'}`}
                      onClick={() => e !== d.estado && hacer(() => api.socEstado(d.id, e), `Incidente en estado ${e}.`)}>{e}</button>
            </li>
          )
        })}
      </ol>
      {aviso && <div className="mt-3"><Aviso tono={aviso.t}>{aviso.m}</Aviso></div>}

      <div className="mt-4 grid gap-4 lg:grid-cols-2">
        <div>
          <h3 className="etiqueta mb-2">Respuesta recomendada</h3>
          <div className="space-y-1.5">
            {(RECOMENDADAS[d.escenario] ?? []).filter((r) => r.accion !== 'bloquear_usuario' || yo?.usuario.rol === 'ADMINISTRATOR').map((r) => (
              <div key={r.accion} className="flex gap-1.5">
                {r.obj && (
                  <select className="campo w-36 py-1 text-xs" value={obj[r.obj]} onChange={(e) => setObj({ ...obj, [r.obj!]: e.target.value })}>
                    {(r.obj === 'cuenta' ? CUENTAS : CONJUNTOS).map((x) => <option key={x}>{x}</option>)}
                  </select>
                )}
                <button className="boton flex-1 justify-start px-2 py-1.5 text-left text-xs" onClick={() => responder(r.accion, r.obj)}>{acciones[r.accion]}</button>
              </div>
            ))}
          </div>
          <h3 className="etiqueta mb-2 mt-4">Evidencia</h3>
          <Evidencia e={d.evidencia} />
        </div>
        <div>
          <h3 className="etiqueta mb-2">Cronología</h3>
          <ol className="max-h-56 space-y-1.5 overflow-y-auto border-l border-borde-fuerte pl-3 text-xs">
            {[...d.hechos.map((h) => ({ ts: h.ts, t: h.titulo, c: 'text-critico', p: 'detección' })),
              ...d.acciones_realizadas.map((a) => ({ ts: a.ts, t: `${acciones[a.accion] ?? a.accion}${a.objetivo ? ` (${a.objetivo})` : ''} · ${a.autor}`, c: 'text-com', p: 'respuesta' })),
              ...d.notas.map((n) => ({ ts: n.ts, t: `${n.autor}: ${n.texto}`, c: 'text-tenue', p: 'nota' }))]
              .sort((a, b) => a.ts.localeCompare(b.ts)).map((x, i) => (
                <li key={i}><span className="font-mono text-apagado">{fecha(x.ts).slice(-8)}</span> <span className={`font-mono text-[10px] uppercase ${x.c}`}>{x.p}</span> {x.t}</li>
              ))}
          </ol>
          <form className="mt-2 flex gap-1.5" onSubmit={(e) => { e.preventDefault(); if (nota.trim()) hacer(() => api.socNota(d.id, nota), 'Nota añadida.').then(() => setNota('')) }}>
            <input className="campo py-1.5 text-xs" value={nota} onChange={(e) => setNota(e.target.value)} placeholder="Nota de investigación…" maxLength={1000} />
            <button className="boton px-2 py-1 text-xs">Anotar</button>
          </form>
        </div>
      </div>

      <h3 className="etiqueta mb-2 mt-4">Eventos relacionados ({d.eventos.length})</h3>
      <ul className="max-h-48 space-y-1 overflow-y-auto text-[11.5px]">
        {d.eventos.slice().reverse().map((e) => (
          <li key={e.id} className="flex flex-wrap items-center gap-2 border-b border-borde py-1">
            <span className="font-mono text-apagado">{fecha(e.ts).slice(-8)}</span><InsigniaSeveridad s={e.severidad} />
            <span className="font-mono text-[10.5px] text-tenue">{e.categoria}</span><span>{e.descripcion}</span>
          </li>
        ))}
      </ul>
    </div>
  )
}

function BlueTeam({ incs, acciones, alCambiar }: { incs: IncidenteResumen[]; acciones: Record<string, string>; alCambiar: () => void }) {
  const [sel, setSel] = useState<number | null>(null)
  const [verResueltos, setVerResueltos] = useState(false)
  const lista = incs.filter((i) => verResueltos || i.estado !== 'RESUELTO')
  const actual = sel ?? lista[0]?.id ?? null
  return (
    <div className="grid gap-4 xl:grid-cols-[1fr_1.6fr]">
      <div className="panel p-3">
        <div className="mb-2 flex items-center justify-between px-1">
          <h3 className="etiqueta">Cola de incidentes ({lista.length})</h3>
          <label className="flex items-center gap-1.5 text-[11px] text-tenue"><input type="checkbox" checked={verResueltos} onChange={(e) => setVerResueltos(e.target.checked)} />resueltos</label>
        </div>
        {lista.length === 0 && <p className="px-1 py-6 text-center text-sm text-ok">● Sin incidentes abiertos.</p>}
        <ul className="max-h-[42rem] space-y-1.5 overflow-y-auto">
          {lista.map((i) => (
            <li key={i.id}>
              <button onClick={() => setSel(i.id)} className={`w-full rounded-md border p-2.5 text-left transition-colors ${actual === i.id ? 'border-com/50 bg-com/10' : 'border-borde hover:border-borde-fuerte'}`}
                      style={{ borderLeft: `3px solid ${COLOR_SEV[i.severidad]}` }}>
                <div className="flex items-center gap-2 text-[11px]">
                  <InsigniaSeveridad s={i.severidad} /><span className="font-mono text-apagado">#{i.id} · {NOMBRE[i.escenario] ?? i.escenario}</span>
                  <span className={`ml-auto font-mono text-[10px] ${TONO_ESTADO[i.estado]}`}>{i.estado}</span>
                </div>
                <div className="mt-1 text-sm leading-snug">{i.titulo}</div>
                <div className="mt-1 font-mono text-[10.5px] text-apagado">{fecha(i.abierto)} · {i.actor ?? 'actor desconocido'} · {i.hechos} hechos · {i.acciones} respuestas</div>
              </button>
            </li>
          ))}
        </ul>
      </div>
      {actual ? <Detalle key={actual} id={actual} acciones={acciones} alCambiar={alCambiar} /> : <div className="panel grid place-items-center p-10 text-sm text-apagado">Selecciona un incidente.</div>}
    </div>
  )
}

/* ── Línea temporal ────────────────────────────────────────────────────── */
function Timeline({ incs, eventos }: { incs: IncidenteResumen[]; eventos: SocEvento[] }) {
  const ahora = Date.now()
  const ataque = eventos.filter((e) => e.entorno === 'SANDBOX_RED' && e.actor && !e.categoria.startsWith('respuesta_') && !e.categoria.startsWith('incidente'))
  const respuestas = eventos.filter((e) => e.categoria.startsWith('respuesta_'))
  // El eje cubre los incidentes y las acciones del atacante (no todo el registro), con un mínimo de 5 min.
  const tiempos = [...incs.map((i) => Date.parse(i.abierto)), ...ataque.map((e) => Date.parse(e.ts))]
  const t0 = Math.min(tiempos.length ? Math.min(...tiempos) - 20_000 : ahora, ahora - 300_000)
  const W = 1000, IZQ = 110, FILA = 38, H = 30 + ESCENARIOS.length * FILA
  const x = (t: number) => IZQ + ((t - t0) / Math.max(1, ahora - t0)) * (W - IZQ - 10)
  const marcas = useMemo(() => Array.from({ length: 6 }, (_, k) => t0 + (k * (ahora - t0)) / 5), [t0, ahora])
  return (
    <div className="panel overflow-x-auto p-4">
      <svg viewBox={`0 0 ${W} ${H}`} className="min-w-[760px]" role="img" aria-label="Línea temporal de incidentes por escenario">
        {marcas.map((t, k) => (
          <g key={k}><line x1={x(t)} x2={x(t)} y1={18} y2={H} stroke="rgb(120 160 220 / 0.12)" />
            <text x={x(t)} y={12} textAnchor="middle" fill="#66748c" fontSize="10" fontFamily="JetBrains Mono, monospace">{new Date(t).toLocaleTimeString('es-ES')}</text></g>
        ))}
        {ESCENARIOS.map((esc, f) => {
          const y = 30 + f * FILA
          return (
            <g key={esc}>
              <text x={0} y={y + 14} fill="#93a1b8" fontSize="11" fontFamily="Inter, sans-serif">{NOMBRE[esc]}</text>
              <line x1={IZQ} x2={W - 10} y1={y + 10} y2={y + 10} stroke="rgb(120 160 220 / 0.15)" />
              {ataque.filter((e) => CATEGORIAS[esc].includes(e.categoria)).map((e) => (
                <line key={e.id} x1={x(Date.parse(e.ts))} x2={x(Date.parse(e.ts))} y1={y + 3} y2={y + 17} stroke="#f87171" strokeOpacity={0.45} />
              ))}
              {incs.filter((i) => i.escenario === esc).map((i) => {
                const a = x(Date.parse(i.abierto)), b = x(i.cerrado ? Date.parse(i.cerrado) : ahora)
                return (
                  <g key={i.id}>
                    <rect x={a} y={y + 5} width={Math.max(3, b - a)} height={10} rx={2} fill={i.estado === 'RESUELTO' ? '#34d399' : i.estado === 'CONTENIDO' ? '#60a5fa' : COLOR_SEV[i.severidad]} fillOpacity={0.35} stroke={COLOR_SEV[i.severidad]} />
                    <circle cx={a} cy={y + 10} r={5} fill={COLOR_SEV[i.severidad]}><title>#{i.id} {i.titulo} · {i.estado}</title></circle>
                  </g>
                )
              })}
              {respuestas.filter((e) => incs.some((i) => i.id === e.incidente_id && i.escenario === esc)).map((e) => (
                <path key={e.id} d={`M${x(Date.parse(e.ts))},${y + 1} l4,6 l-8,0 z`} fill="#60a5fa"><title>{e.descripcion}</title></path>
              ))}
            </g>
          )
        })}
      </svg>
      <div className="mt-3 flex flex-wrap gap-4 text-[11px] text-tenue">
        <span className="flex items-center gap-1.5"><span className="h-3 w-px bg-critico" />acción del atacante</span>
        <span className="flex items-center gap-1.5"><span className="size-2.5 rounded-full bg-critico" />detección (color = severidad)</span>
        <span className="flex items-center gap-1.5"><span className="text-com">▼</span>respuesta del Blue Team</span>
        <span className="flex items-center gap-1.5"><span className="h-2 w-4 rounded-sm bg-com/40" />contenido</span>
        <span className="flex items-center gap-1.5"><span className="h-2 w-4 rounded-sm bg-ok/40" />resuelto</span>
      </div>
      <ol className="mt-4 space-y-1 border-l border-borde-fuerte pl-3 text-xs">
        {incs.slice(0, 30).map((i) => (
          <li key={i.id} className="flex flex-wrap items-center gap-2">
            <span className="font-mono text-apagado">{fecha(i.abierto)}</span><InsigniaSeveridad s={i.severidad} />
            <span className={`font-mono text-[10px] ${TONO_ESTADO[i.estado]}`}>{i.estado}</span><span>#{i.id} {i.titulo}</span>
            {i.cerrado && <span className="text-apagado">· cerrado {fecha(i.cerrado).slice(-8)}</span>}
          </li>
        ))}
      </ol>
    </div>
  )
}

/* ── Red Team ──────────────────────────────────────────────────────────── */
function RedTeam({ m, eventos }: { m: Marcador[]; eventos: SocEvento[] }) {
  const tot = m.reduce((a, x) => ({ at: a.at + x.ataques, de: a.de + x.detectados, co: a.co + x.contenidos, re: a.re + x.resueltos }), { at: 0, de: 0, co: 0, re: 0 })
  const max = Math.max(1, ...m.map((x) => x.ataques))
  const actividad = eventos.filter((e) => e.entorno === 'SANDBOX_RED' && e.actor && !e.categoria.startsWith('respuesta_') && !e.categoria.startsWith('incidente_estado'))
  return (
    <div className="grid gap-4 xl:grid-cols-[1.4fr_1fr]">
      <div className="panel p-4">
        <h3 className="etiqueta mb-3">Marcador Red Team frente a Blue Team</h3>
        <div className="mb-4 grid grid-cols-4 gap-2 text-center">
          {[['Acciones de ataque', tot.at, 'text-critico'], ['Detectados', tot.de, 'text-aviso'], ['Contenidos', tot.co, 'text-com'], ['Resueltos', tot.re, 'text-ok']].map(([k, v, c]) => (
            <div key={k as string} className="rounded-md border border-borde py-2"><div className={`font-mono text-2xl font-semibold ${c}`}>{v}</div><div className="text-[11px] text-apagado">{k}</div></div>
          ))}
        </div>
        <table className="tabla">
          <thead><tr><th>Escenario</th><th>Ataques</th><th>Det.</th><th>Cont.</th><th>Res.</th><th>MTTD</th><th>MTTR</th></tr></thead>
          <tbody>{m.map((x) => (
            <tr key={x.escenario}>
              <td><div className="text-sm">{x.nombre}</div><div className="mt-1 h-1 rounded bg-panel-2"><div className="h-1 rounded bg-critico" style={{ width: `${(100 * x.ataques) / max}%` }} /></div></td>
              <td className="font-mono">{x.ataques}</td><td className="font-mono text-aviso">{x.detectados}</td>
              <td className="font-mono text-com">{x.contenidos}</td><td className="font-mono text-ok">{x.resueltos}</td>
              <td className="font-mono text-xs">{dur(x.mttd_s)}</td><td className="font-mono text-xs">{dur(x.mttr_s)}</td>
            </tr>
          ))}</tbody>
        </table>
        <p className="mt-2 text-[11px] text-apagado">MTTD: tiempo medio desde la primera acción del atacante hasta la detección. MTTR: desde la detección hasta el cierre.</p>
      </div>
      <div className="panel p-4">
        <h3 className="etiqueta mb-2">Actividad del atacante (sandbox)</h3>
        <ul className="max-h-[32rem] space-y-1 overflow-y-auto text-[11.5px]">
          {actividad.length === 0 && <li className="text-apagado">Sin actividad.</li>}
          {actividad.map((e) => (
            <li key={e.id} className="border-b border-borde py-1">
              <div className="flex items-center gap-2"><span className="font-mono text-apagado">{fecha(e.ts).slice(-8)}</span><InsigniaSeveridad s={e.severidad} />
                <span className="font-mono text-critico">{e.actor}</span><span className="font-mono text-[10.5px] text-tenue">{e.categoria}</span></div>
              <div className="mt-0.5">{e.descripcion}</div>
            </li>
          ))}
        </ul>
      </div>
    </div>
  )
}

/* ── Consola de eventos ────────────────────────────────────────────────── */
function Eventos() {
  const [f, setF] = useState({ severidad_min: 'INFO', entorno: '', categoria: '' })
  const [lista, setLista] = useState<SocEvento[]>([])
  useEffect(() => {
    const cargar = () => api.socEventos({ ...f, limite: 300 }).then(setLista).catch(() => {})
    cargar(); const t = window.setInterval(cargar, 3000); return () => window.clearInterval(t)
  }, [f])
  return (
    <div className="panel p-4">
      <div className="mb-3 grid gap-2 sm:grid-cols-3">
        <select className="campo" value={f.severidad_min} onChange={(e) => setF({ ...f, severidad_min: e.target.value })}>
          {SEV.map((s) => <option key={s} value={s}>{s === 'INFO' ? 'Todas las severidades' : `${s} o superior`}</option>)}
        </select>
        <select className="campo" value={f.entorno} onChange={(e) => setF({ ...f, entorno: e.target.value })}>
          <option value="">Todos los entornos</option><option value="SISTEMA">SISTEMA</option><option value="OPERACIONES">OPERACIONES</option><option value="SANDBOX_RED">SANDBOX_RED</option>
        </select>
        <input className="campo" value={f.categoria} onChange={(e) => setF({ ...f, categoria: e.target.value })} placeholder="Filtrar por categoría (login, comando…)" />
      </div>
      <div className="max-h-[40rem] overflow-y-auto rounded-md border border-borde bg-black/50 p-2 font-mono text-[11.5px]">
        {lista.map((e) => (
          <div key={e.id} className="flex flex-wrap gap-x-3 border-b border-borde/50 px-1 py-1">
            <span className="text-apagado">{fecha(e.ts)}</span>
            <span className="w-16" style={{ color: COLOR_SEV[e.severidad] }}>{e.severidad}</span>
            <span className="w-24 text-apagado">{e.entorno}</span>
            <span className="w-40 truncate text-tenue">{e.categoria}</span>
            <span className="min-w-0 flex-1 text-texto">{e.descripcion}</span>
          </div>
        ))}
      </div>
    </div>
  )
}

/* ── Informes ──────────────────────────────────────────────────────────── */
function Informes({ incs }: { incs: IncidenteResumen[] }) {
  return (
    <div className="grid gap-4 lg:grid-cols-[1fr_1.4fr]">
      <div className="panel p-4">
        <h3 className="etiqueta mb-2">Informe general de seguridad</h3>
        <p className="mb-3 text-sm text-tenue">Resumen de las últimas 24 h, marcador Red frente a Blue y tabla de todos los incidentes, en Markdown.</p>
        <a className="boton boton-primario" href="/api/soc/informe" download>Descargar informe general</a>
      </div>
      <div className="panel p-4">
        <h3 className="etiqueta mb-2">Informes por incidente</h3>
        <table className="tabla">
          <thead><tr><th>#</th><th>Incidente</th><th>Estado</th><th /></tr></thead>
          <tbody>{incs.map((i) => (
            <tr key={i.id}><td className="font-mono">{i.id}</td><td><InsigniaSeveridad s={i.severidad} /> <span className="ml-1">{i.titulo}</span></td>
              <td className={`font-mono text-[11px] ${TONO_ESTADO[i.estado]}`}>{i.estado}</td>
              <td className="text-right"><a className="boton px-2 py-1 text-xs" href={`/api/soc/incidentes/${i.id}/informe`} download>.md</a></td></tr>
          ))}</tbody>
        </table>
      </div>
    </div>
  )
}

export function Soc() {
  const [p, setP] = useState<Pestana>('blue')
  const [r, setR] = useState<SocResumen | null>(null)
  const [incs, setIncs] = useState<IncidenteResumen[]>([])
  const [ev, setEv] = useState<SocEvento[]>([])
  const [m, setM] = useState<Marcador[]>([])
  const [acciones, setAcciones] = useState<Record<string, string>>({})
  const [error, setError] = useState<string | null>(null)
  const cargar = useCallback(() => {
    api.socResumen().then(setR).catch((e) => setError(msg(e)))
    api.socIncidentes().then(setIncs).catch(() => {})
    api.socEventos({ limite: 600 }).then(setEv).catch(() => {})
    api.socMarcador().then(setM).catch(() => {})
  }, [])
  useEffect(() => { api.socAcciones().then(setAcciones).catch(() => {}); cargar(); const t = window.setInterval(cargar, 4000); return () => window.clearInterval(t) }, [cargar])
  return (
    <>
      <Cabecera codigo="SOC · Security Operations Center" titulo="Centro de operaciones de seguridad">
        Detecta, investiga y responde a los incidentes que provoca el Red Team en el sandbox. Cada respuesta queda registrada y contiene el incidente.
      </Cabecera>
      {error && <div className="mb-4"><Aviso>{error}</Aviso></div>}
      {r && <Kpis r={r} />}
      <div role="tablist" className="mb-4 flex flex-wrap gap-1 border-b border-borde">
        {PESTANAS.map(([id, t]) => (
          <button key={id} role="tab" aria-selected={p === id} onClick={() => setP(id)}
                  className={`-mb-px border-b-2 px-3 py-2 text-sm font-medium ${p === id ? 'border-com text-texto' : 'border-transparent text-tenue hover:text-texto'}`}>
            {t}{id === 'blue' && r?.incidentes_activos ? <span className="ml-1.5 rounded bg-critico/20 px-1.5 font-mono text-[10px] text-critico">{r.incidentes_activos}</span> : null}
          </button>
        ))}
      </div>
      {p === 'blue' && <BlueTeam incs={incs} acciones={acciones} alCambiar={cargar} />}
      {p === 'timeline' && <Timeline incs={incs} eventos={ev} />}
      {p === 'red' && <RedTeam m={m} eventos={ev} />}
      {p === 'eventos' && <Eventos />}
      {p === 'informes' && <Informes incs={incs} />}
    </>
  )
}
