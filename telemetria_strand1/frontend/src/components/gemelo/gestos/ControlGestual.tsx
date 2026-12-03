/**
 * Control gestual de la escena 3D. Vive DENTRO del <Canvas> de Modelo3D (tiene
 * acceso a la cámara, a los controles y al raycaster) y lee el estado gestual
 * del puente en cada fotograma, sin pasar por React.
 *
 * Máquina de modos, según el gesto principal:
 *   abierta   → «rotando»: embrague; desplazar la palma gira el satélite entero
 *               (grupo raíz de interacción, nunca el del giro de presentación).
 *   pinza     → «seleccion»: raycast desde el punto de pinza; selecciona el
 *               componente registrado que haya debajo (o deselecciona si no
 *               hay ninguno). Mantener la pinza `ARMAR_ARRASTRE_MS` →
 *               «arrastrando»: la pieza sigue a la pinza en un plano paralelo
 *               a la pantalla que pasa por el punto agarrado, dentro de sus
 *               límites. Abrir los dedos la suelta donde esté.
 *   dos_manos → «zoom»: la distancia de la cámara sigue a la separación.
 *   puño      → «reinicio»: mantenido `PUNO_REINICIO_MS`, restablece todo.
 *   dos puños → «vista»: mantenidos `DOS_PUNOS_MS`, alterna la vista explotada
 *               (una vez por gesto: hay que abrir las manos para repetir).
 * Entre modos no hay mezcla: cada gesto solo escribe su propia transformación.
 *
 * Lo que NO hace: escribir en los grupos de presentación (animaciones), tocar
 * la telemetría, ni cambiar colores de estado. La selección pasa por el mismo
 * `onSeleccion` que el clic y la lista.
 *
 * Además dibuja un cursor (elemento DOM sobre el lienzo) donde apunta la mano,
 * con el nombre del componente señalado.
 */

import { useContext, useEffect, useMemo, useRef } from 'react'
import { useFrame, useThree } from '@react-three/fiber'
import { MathUtils, Plane, Quaternion, Raycaster, Vector2, Vector3 } from 'three'
import type { Camera, Material, Mesh, Object3D } from 'three'
import { COMPONENTES } from '../../../data/referenciaStrand1'
import {
  ARMAR_ARRASTRE_MS, DOS_PUNOS_MS, ESTADO_CADUCA_MS, MARGEN_CAMARA, PUNO_REINICIO_MS, VEL_MAX_ROTACION, amortiguacion,
} from '../../../lib/gestos/ajustes'
import { distanciaZoom, limitarDesplazamiento, pantallaANdc, rotacionObjetivo } from '../../../lib/gestos/mapeo'
import type { ModoAccion, PuenteGestual } from '../../../lib/gestos/puente'
import type { EstadoGestual, ManoClasificada, Punto2 } from '../../../lib/gestos/tipos'
import { RegistroContexto } from './registro'

/** Límites de distancia de la cámara: los mismos que OrbitControls en Modelo3D. */
const DISTANCIA_MIN = 3
const DISTANCIA_MAX = 22

type Modo = 'libre' | 'rotando' | 'pinza' | 'zoom' | 'reinicio' | 'vista'

interface Maquina {
  modo: Modo
  manoId: number | null
  // rotando
  ancla: Punto2
  qInicio: Quaternion
  // pinza / arrastre
  objetivo: string | null
  armadoEn: number
  plano: Plane
  agarre: Vector3
  inicioMundo: Vector3
  // zoom
  sepInicial: number | null
  distInicial: number
  distActual: number
  // reinicio / vista (gestos mantenidos)
  inicioPuno: number
  disparado: boolean
  // señalado (hover)
  senalado: string | null
  ultimoT: number
}

interface ControlesConObjetivo {
  target: Vector3
}

function nombreDe(id: string | null): string {
  if (!id) return ''
  return COMPONENTES.find((c) => c.id === id)?.nombre ?? id
}

/** Una malla casi transparente (el chasis abierto) no bloquea la selección. */
function opaca(o: Object3D): boolean {
  const material = (o as Mesh).material as Material | Material[] | undefined
  if (!material) return false
  const lista = Array.isArray(material) ? material : [material]
  return lista.some((m) => m.visible && !(m.transparent && m.opacity < 0.2))
}

interface Props {
  puente: PuenteGestual
  /** Selección actual: su etiqueta ya la dibuja el modelo, el cursor no la repite. */
  seleccion: string | null
  onSeleccion: (id: string | null) => void
}

export function ControlGestual({ puente, seleccion, onSeleccion }: Props) {
  const registro = useContext(RegistroContexto)
  const camera = useThree((s) => s.camera)
  const gl = useThree((s) => s.gl)
  const controls = useThree((s) => s.controls) as unknown as ControlesConObjetivo | null
  const raycaster = useMemo(() => new Raycaster(), [])
  const seleccionar = useRef(onSeleccion)
  const seleccionActual = useRef(seleccion)
  useEffect(() => {
    seleccionar.current = onSeleccion
    seleccionActual.current = seleccion
  }, [onSeleccion, seleccion])

  const maq = useRef<Maquina>({
    modo: 'libre', manoId: null,
    ancla: { x: 0, y: 0 }, qInicio: new Quaternion(),
    objetivo: null, armadoEn: 0, plano: new Plane(), agarre: new Vector3(), inicioMundo: new Vector3(),
    sepInicial: null, distInicial: 0, distActual: 0,
    inicioPuno: 0, disparado: false,
    senalado: null, ultimoT: -1,
  })

  // Cursor DOM sobre el lienzo (sin React: se actualiza en useFrame).
  const cursor = useRef<{ raiz: HTMLDivElement; texto: HTMLSpanElement } | null>(null)
  useEffect(() => {
    const padre = gl.domElement.parentElement
    if (!padre) return
    const raiz = document.createElement('div')
    raiz.className = 'gd-cursor-gestual'
    raiz.setAttribute('aria-hidden', 'true')
    const punto = document.createElement('span')
    punto.className = 'gd-cursor-punto'
    const texto = document.createElement('span')
    texto.className = 'gd-cursor-texto'
    raiz.append(punto, texto)
    padre.appendChild(raiz)
    cursor.current = { raiz, texto }
    return () => {
      raiz.remove()
      cursor.current = null
    }
  }, [gl])

  // Solo en desarrollo: la cámara, para inspeccionar el zoom desde la consola.
  useEffect(() => {
    if (!import.meta.env.DEV) return
    const w = window as unknown as { __camaraGemelo?: Camera }
    w.__camaraGemelo = camera
    return () => {
      if (w.__camaraGemelo === camera) delete w.__camaraGemelo
    }
  }, [camera])

  // Al desmontar (cerrar el panel o cambiar de página) la acción queda inactiva.
  useEffect(() => () => puente.publicar({ modo: 'inactivo', objetivo: null, progreso: 0 }), [puente])

  /** Componente registrado bajo un punto de pantalla, y el punto 3D del impacto. */
  const apuntar = (p: Punto2, cam: Camera): { id: string; punto: Vector3 } | null => {
    if (!registro) return null
    const ndc = pantallaANdc(p, MARGEN_CAMARA)
    raycaster.setFromCamera(new Vector2(ndc.x, ndc.y), cam)
    for (const impacto of raycaster.intersectObjects(registro.objetivos(), true)) {
      if (!opaca(impacto.object)) continue
      const id = registro.idDe(impacto.object)
      if (id && registro.obtener(id)?.seleccionable) return { id, punto: impacto.point.clone() }
    }
    return null
  }

  useFrame((_, dt) => {
    const m = maq.current
    const ahora = performance.now()
    const crudo = puente.estado.current
    const e: EstadoGestual | null = crudo && ahora - crudo.t < ESTADO_CADUCA_MS ? crudo : null
    const aj = puente.ajustes
    const lambda = amortiguacion(aj.suavizado)
    const nuevoFotograma = !!e && e.t !== m.ultimoT
    if (e) m.ultimoT = e.t

    // ── Modo deseado ──────────────────────────────────────────────────────
    const principal = e?.principal ?? 'ninguno'
    const deseado: Modo =
      principal === 'abierta' && aj.rotar ? 'rotando'
        : principal === 'pinza' ? 'pinza'
          : principal === 'dos_manos' && aj.zoom ? 'zoom'
            : principal === 'puno' && aj.reinicioConPuno ? 'reinicio'
              : principal === 'dos_punos' && aj.vistaConPunos ? 'vista'
                : 'libre'

    const mano = (pred: (h: ManoClasificada) => boolean): ManoClasificada | undefined =>
      e?.manos.find((h) => h.id === m.manoId && pred(h)) ?? e?.manos.find(pred)

    if (deseado !== m.modo) {
      m.modo = deseado
      m.manoId = null
      m.objetivo = null
      if (deseado === 'rotando') {
        const h = mano((x) => x.gesto === 'abierta')
        const raiz = registro?.obtenerRaiz()
        if (h && raiz) {
          m.manoId = h.id
          m.ancla = { ...h.palma }
          m.qInicio.copy(raiz.quaternion)
        }
      } else if (deseado === 'pinza') {
        const h = mano((x) => x.gesto === 'pinza')
        if (h) {
          m.manoId = h.id
          const blanco = apuntar(h.pinza, camera)
          seleccionar.current(blanco?.id ?? null)
          const entrada = blanco && registro?.obtener(blanco.id)
          if (blanco && entrada && aj.mover) {
            m.objetivo = blanco.id
            m.armadoEn = ahora + ARMAR_ARRASTRE_MS
            m.agarre.copy(blanco.punto)
            entrada.objeto.getWorldPosition(m.inicioMundo)
            const normal = camera.getWorldDirection(new Vector3())
            m.plano.setFromNormalAndCoplanarPoint(normal, blanco.punto)
          } else if (blanco) {
            m.objetivo = blanco.id
            m.armadoEn = Infinity
          }
        }
      } else if (deseado === 'zoom') {
        const objetivo = controls?.target ?? new Vector3()
        m.sepInicial = e?.separacion ?? null
        m.distInicial = camera.position.distanceTo(objetivo)
        m.distActual = m.distInicial
      } else if (deseado === 'reinicio' || deseado === 'vista') {
        m.inicioPuno = ahora
        m.disparado = false
      }
    }

    // ── Aplicación del modo ───────────────────────────────────────────────
    let accion: ModoAccion = e ? 'libre' : 'inactivo'
    let objetivoAccion: string | null = null
    let progreso = 0
    let punteroEn: Punto2 | null = null

    if (m.modo === 'rotando') {
      const h = mano((x) => x.gesto === 'abierta')
      const raiz = registro?.obtenerRaiz()
      if (h && raiz && m.manoId !== null) {
        accion = 'rotando'
        punteroEn = h.palma
        const padre = raiz.parent
        const qPadre = padre ? padre.getWorldQuaternion(new Quaternion()) : new Quaternion()
        const derecha = new Vector3(1, 0, 0).applyQuaternion(camera.quaternion).applyQuaternion(qPadre.invert())
        const objetivo = rotacionObjetivo(
          m.qInicio,
          { x: h.palma.x - m.ancla.x, y: h.palma.y - m.ancla.y },
          aj.sensibilidad,
          { horizontal: aj.ejeHorizontal, vertical: aj.ejeVertical },
          derecha,
        )
        // Suavizado + límite de velocidad angular.
        const paso = Math.min(VEL_MAX_ROTACION * dt, raiz.quaternion.angleTo(objetivo) * (1 - Math.exp(-lambda * dt)))
        raiz.quaternion.rotateTowards(objetivo, paso)
      }
    } else if (m.modo === 'pinza') {
      const h = mano((x) => x.gesto === 'pinza')
      if (h) punteroEn = h.pinza
      accion = 'seleccion'
      objetivoAccion = m.objetivo
      const entrada = m.objetivo ? registro?.obtener(m.objetivo) : undefined
      if (h && entrada && ahora >= m.armadoEn) {
        accion = 'arrastrando'
        const ndc = pantallaANdc(h.pinza, MARGEN_CAMARA)
        raycaster.setFromCamera(new Vector2(ndc.x, ndc.y), camera)
        const punto = raycaster.ray.intersectPlane(m.plano, new Vector3())
        const padre = entrada.objeto.parent
        if (punto && padre) {
          const deseadoMundo = m.inicioMundo.clone().add(punto.sub(m.agarre))
          const local = padre.worldToLocal(deseadoMundo)
          const desplazamiento = limitarDesplazamiento(local.sub(entrada.inicial.posicion), entrada.limites)
          const destino = entrada.inicial.posicion.clone().add(desplazamiento)
          const o = entrada.objeto.position
          o.set(
            MathUtils.damp(o.x, destino.x, lambda, dt),
            MathUtils.damp(o.y, destino.y, lambda, dt),
            MathUtils.damp(o.z, destino.z, lambda, dt),
          )
        }
      } else if (m.objetivo && !entrada) {
        // La pieza se desmontó (cambio a vista exterior): se suelta.
        m.objetivo = null
      }
    } else if (m.modo === 'zoom') {
      accion = 'zoom'
      if (m.sepInicial === null && e?.separacion != null) m.sepInicial = e.separacion
      if (m.sepInicial !== null && e?.separacion != null) {
        const objetivo = controls?.target ?? new Vector3()
        const destino = distanciaZoom(m.distInicial, m.sepInicial, e.separacion, aj.sensibilidad, DISTANCIA_MIN, DISTANCIA_MAX)
        m.distActual = MathUtils.damp(m.distActual, destino, lambda, dt)
        const dir = camera.position.clone().sub(objetivo).normalize()
        camera.position.copy(objetivo).addScaledVector(dir, m.distActual)
      }
    } else if (m.modo === 'reinicio') {
      accion = 'reinicio'
      const h = mano((x) => x.gesto === 'puno')
      if (h) punteroEn = h.palma
      progreso = Math.min((ahora - m.inicioPuno) / PUNO_REINICIO_MS, 1)
      if (progreso >= 1 && !m.disparado) {
        m.disparado = true
        puente.reiniciar()
      }
    } else if (m.modo === 'vista') {
      accion = 'vista'
      if (e && e.manos.length === 2) {
        const [a, b] = e.manos
        punteroEn = { x: (a.palma.x + b.palma.x) / 2, y: (a.palma.y + b.palma.y) / 2 }
      }
      progreso = Math.min((ahora - m.inicioPuno) / DOS_PUNOS_MS, 1)
      if (progreso >= 1 && !m.disparado) {
        m.disparado = true
        puente.alternarVista()
      }
    }

    // ── Señalado (hover) y cursor ─────────────────────────────────────────
    if (m.modo === 'libre' && e && e.manos.length === 1) {
      punteroEn = e.manos[0].pinza
      if (nuevoFotograma) m.senalado = apuntar(punteroEn, camera)?.id ?? null
      objetivoAccion = m.senalado
    } else if (m.modo !== 'pinza') {
      m.senalado = null
    }

    const c = cursor.current
    if (c) {
      if (punteroEn) {
        const ndc = pantallaANdc(punteroEn, MARGEN_CAMARA)
        const r = gl.domElement.getBoundingClientRect()
        const x = ((ndc.x + 1) / 2) * r.width
        const y = ((1 - ndc.y) / 2) * r.height
        c.raiz.style.display = 'block'
        c.raiz.style.transform = `translate(${x.toFixed(1)}px, ${y.toFixed(1)}px)`
        c.raiz.dataset.modo = accion
        c.texto.textContent =
          accion === 'reinicio' ? `Restablecer ${Math.round(progreso * 100)} %`
            : accion === 'vista' ? `Cambiar vista ${Math.round(progreso * 100)} %`
            : objetivoAccion === seleccionActual.current ? ''
              : nombreDe(objetivoAccion)
      } else {
        c.raiz.style.display = 'none'
      }
    }

    puente.publicar({ modo: accion, objetivo: objetivoAccion, progreso })
  })

  return null
}
