/**
 * Panel de control gestual del gemelo digital: cámara, detección, gesto
 * reconocido, acción en curso, ajustes, ayuda y calibración.
 *
 * Este panel solo se monta cuando el usuario abre «Control gestual»; al
 * cerrarlo se desmonta, y con él se paran la cámara y el bucle de detección y
 * se libera el modelo. Las manipulaciones hechas se conservan hasta que se
 * restablecen (aquí o con el botón «Restablecer» sobre el modelo).
 *
 * La acción sobre la escena la hace ControlGestual, dentro del lienzo, leyendo
 * el puente que este panel escribe (estado gestual y ajustes).
 */

import { useEffect, useMemo, useState, useSyncExternalStore } from 'react'
import { Sello } from '../comunes'
import { COMPONENTES } from '../../../data/referenciaStrand1'
import { cargarAjustes, guardarAjustes, suavizadoAUnEuro } from '../../../lib/gestos/ajustes'
import type { AjustesGestuales } from '../../../lib/gestos/ajustes'
import { PARAMETROS_POR_OMISION as UMBRALES } from '../../../lib/gestos/clasificador'
import type { AccionGestual, PuenteGestual } from '../../../lib/gestos/puente'
import { TEXTO_GESTO } from '../../../lib/gestos/tipos'
import type { GestoMano } from '../../../lib/gestos/tipos'
import { useCamara } from '../../../lib/gestos/useCamara'
import type { EstadoCamara } from '../../../lib/gestos/useCamara'
import { useSeguimientoManos } from '../../../lib/gestos/useSeguimientoManos'
import type { EstadoModelo } from '../../../lib/gestos/useSeguimientoManos'
import { AyudaGestos } from './AyudaGestos'
import { ControlesAjustes } from './ControlesAjustes'
import { VistaCamara } from './VistaCamara'

const nombreDe = (id: string | null) => (id ? COMPONENTES.find((c) => c.id === id)?.nombre ?? id : null)

function textoAccion(a: AccionGestual): string {
  const nombre = nombreDe(a.objetivo)
  const pct = `${Math.round(a.progreso * 100)} %`
  switch (a.modo) {
    case 'inactivo': return '—'
    case 'libre': return nombre ? `Señalando: ${nombre}` : 'En espera'
    case 'rotando': return 'Rotando el modelo'
    case 'seleccion': return nombre ? `Seleccionado: ${nombre}` : 'Pinza sin componente debajo'
    case 'arrastrando': return `Moviendo: ${nombre ?? ''}`
    case 'zoom': return 'Zoom con dos manos'
    case 'reinicio': return `Restablecer: mantén el puño (${pct})`
    case 'vista': return `Cambiar vista: mantén los dos puños (${pct})`
  }
}

const TEXTO_CAMARA: Record<EstadoCamara, { texto: string; tono: string }> = {
  apagada: { texto: 'Apagada', tono: 'gd-t-gris' },
  solicitando: { texto: 'Esperando permiso…', tono: 'gd-t-ambar' },
  activa: { texto: 'Activa', tono: 'gd-t-cian' },
  error: { texto: 'Error', tono: 'gd-t-rojo' },
}

const TEXTO_GESTO_MANO: Record<GestoMano, string> = {
  ninguno: '—',
  abierta: 'abierta',
  pinza: 'pinza',
  puno: 'puño',
}

const TEXTO_MODELO: Record<EstadoModelo, { texto: string; tono: string }> = {
  sin_cargar: { texto: 'Sin cargar', tono: 'gd-t-gris' },
  cargando: { texto: 'Cargando…', tono: 'gd-t-ambar' },
  listo: { texto: 'Listo', tono: 'gd-t-cian' },
  error: { texto: 'Error', tono: 'gd-t-rojo' },
}

/** La ayuda se abre sola la primera vez; después, recuerda si se cerró. */
const CLAVE_AYUDA = 'strand1.gestos.ayudaVista'
function ayudaYaVista(): boolean {
  try {
    return localStorage.getItem(CLAVE_AYUDA) === '1'
  } catch {
    return false
  }
}

interface Props {
  onCerrar: () => void
  puente: PuenteGestual
  /** Componente seleccionado en la página (por gesto, clic o lista). */
  seleccion: string | null
}

export function PanelGestual({ onCerrar, puente, seleccion }: Props) {
  const accion = useSyncExternalStore(puente.suscribir, puente.instantanea)
  const [ajustes, setAjustes] = useState<AjustesGestuales>(cargarAjustes)
  // Los ajustes viven en el puente (los lee la escena en cada fotograma).
  useEffect(() => {
    puente.ajustes = ajustes
    guardarAjustes(ajustes)
  }, [puente, ajustes])
  const suavizado = useMemo(() => suavizadoAUnEuro(ajustes.suavizado), [ajustes.suavizado])

  const camara = useCamara()
  const activa = camara.estado === 'activa'
  const seguimiento = useSeguimientoManos(camara.videoRef, activa, puente.estado, suavizado)
  const { estadisticas: est } = seguimiento
  const detectando = activa && seguimiento.estadoModelo === 'listo'
  const [ayudaAbierta] = useState(() => !ayudaYaVista())

  const aviso =
    camara.estado === 'solicitando'
      ? 'Acepta el permiso de cámara en el navegador'
      : camara.estado === 'error'
        ? 'Cámara no disponible'
        : 'Cámara apagada'

  return (
    <section className="gd-panel" aria-label="Control gestual">
      <h2 className="gd-panel-titulo">
        <span>Control gestual</span>
        <button type="button" className="gd-btn gd-btn-solo" onClick={onCerrar}
                title="Cierra el panel y apaga la cámara">Cerrar</button>
      </h2>

      <div className="gd-gestos">
        <VistaCamara videoRef={camara.videoRef} resultadoRef={seguimiento.resultadoRef}
                     gestualRef={seguimiento.gestualRef} activa={activa} aviso={aviso} />

        <div className="gd-gestos-estado">
          <div className="gd-grupo" role="group" aria-label="Cámara">
            {activa || camara.estado === 'solicitando' ? (
              <button type="button" className="gd-btn" onClick={camara.detener}>Detener cámara</button>
            ) : (
              <button type="button" className="gd-btn gd-btn-primario" onClick={() => void camara.iniciar()}>
                Activar cámara
              </button>
            )}
            <button type="button" className="gd-btn" onClick={() => puente.reiniciar()}
                    title="Devuelve todas las piezas, la rotación y la cámara a su estado inicial">
              Restablecer
            </button>
          </div>

          <dl className="gd-gestos-datos" aria-live="polite">
            <dt>Cámara</dt>
            <dd className={TEXTO_CAMARA[camara.estado].tono}>{TEXTO_CAMARA[camara.estado].texto}</dd>
            <dt>Detector</dt>
            <dd className={TEXTO_MODELO[seguimiento.estadoModelo].tono}>
              {TEXTO_MODELO[seguimiento.estadoModelo].texto}
              {seguimiento.estadoModelo === 'listo' && seguimiento.delegado && (
                <span className="gd-t-gris"> · {seguimiento.delegado}</span>
              )}
            </dd>
            <dt>Manos</dt>
            <dd className="gd-mono">{detectando ? est.manos : '—'}</dd>
            <dt>Gesto</dt>
            <dd className={detectando && seguimiento.principal !== 'ninguno' ? 'gd-t-cian' : 'gd-t-gris'}>
              {detectando ? TEXTO_GESTO[seguimiento.principal] : '—'}
            </dd>
            <dt>Acción</dt>
            <dd className={accion.modo === 'inactivo' || accion.modo === 'libre' ? 'gd-t-gris' : 'gd-t-cian'}>
              {detectando ? textoAccion(accion) : '—'}
            </dd>
            <dt>Seleccionado</dt>
            <dd className={seleccion ? undefined : 'gd-t-gris'}>{nombreDe(seleccion) ?? 'Ninguno'}</dd>
            <dt>Inferencia</dt>
            <dd className="gd-mono">
              {detectando && est.hz > 0 ? `${est.hz.toFixed(0)} Hz · ${est.ms.toFixed(0)} ms` : '—'}
            </dd>
          </dl>

          {camara.error && <p className="gd-gestos-error" role="alert">{camara.error.mensaje}</p>}
          {seguimiento.errorModelo && (
            <p className="gd-gestos-error" role="alert">
              {seguimiento.errorModelo}{' '}
              <button type="button" className="gd-btn gd-btn-solo" onClick={seguimiento.reintentar}>Reintentar</button>
            </p>
          )}
        </div>
      </div>

      <div className="gd-gestos-secciones">
        <details className="gd-gestos-seccion" open={ayudaAbierta}
                 onToggle={(e) => {
                   if (!(e.currentTarget as HTMLDetailsElement).open) {
                     try { localStorage.setItem(CLAVE_AYUDA, '1') } catch { /* sin almacenamiento */ }
                   }
                 }}>
          <summary>Gestos</summary>
          <AyudaGestos ajustes={ajustes} />
        </details>

        <details className="gd-gestos-seccion">
          <summary>Ajustes</summary>
          <ControlesAjustes ajustes={ajustes} onCambio={setAjustes} />
        </details>

        <details className="gd-gestos-seccion gd-gestos-calibracion">
          <summary>Calibración</summary>
          <p className="gd-tarjeta-pie">
            Pinza: distancia pulgar–índice en longitudes de palma; entra por debajo
            de {UMBRALES.pinzaEntra.toFixed(2)} y sale por encima de {UMBRALES.pinzaSale.toFixed(2)}.
            Mano abierta: 4 dedos extendidos (sin contar el pulgar). Puño: ninguno.
          </p>
          {detectando && est.detalle.length > 0 ? (
            <table className="gd-mono">
              <thead><tr><th>Mano</th><th>Gesto</th><th>Pinza</th><th>Dedos</th></tr></thead>
              <tbody>
                {est.detalle.map((m) => (
                  <tr key={m.id}>
                    <td>#{m.id}</td>
                    <td>{TEXTO_GESTO_MANO[m.gesto]}</td>
                    <td className={m.pinza < UMBRALES.pinzaEntra ? 'gd-t-cian' : undefined}>{m.pinza.toFixed(2)}</td>
                    <td>{m.dedos}/4</td>
                  </tr>
                ))}
              </tbody>
            </table>
          ) : (
            <p className="gd-tarjeta-pie">Sin manos a la vista.</p>
          )}
          {detectando && est.separacion !== null && (
            <p className="gd-tarjeta-pie">Separación entre palmas: {est.separacion.toFixed(2)} alturas de imagen</p>
          )}
        </details>
      </div>

      <p className="gd-tarjeta-pie" style={{ marginTop: 8 }}>
        <Sello clase="conceptual" /> Interacción de visualización: no modifica la telemetría, no
        cambia el estado de los componentes y no envía comandos (STRaND-1 no tiene canal de comandos).
        La rotación y las posiciones son de presentación: no son la actitud medida de STRaND-1 (que
        no la transmite) ni un estado de despliegue. El vídeo se procesa en tu navegador y no se
        envía a ningún servidor.
      </p>
    </section>
  )
}
