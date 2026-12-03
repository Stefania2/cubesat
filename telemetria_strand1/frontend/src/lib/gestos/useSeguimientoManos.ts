/**
 * Bucle de detección de manos sobre el vídeo de la cámara.
 *
 * Diseño para no frenar el render 3D:
 * - La inferencia corre como mucho a `HZ_INFERENCIA` (24 Hz), al ritmo de los
 *   fotogramas nuevos de vídeo (`requestVideoFrameCallback`; si el navegador no
 *   lo tiene, `requestAnimationFrame`).
 * - El último resultado se deja en una ref (`resultadoRef`), NO en estado de
 *   React: quien lo necesite a ritmo de fotograma (la vista previa ahora, la
 *   escena 3D en la fase 5) lo lee de ahí sin provocar renders.
 * - Al estado de React solo suben las estadísticas, dos veces por segundo.
 * - Sin cámara activa no hay bucle: no se ejecuta ninguna inferencia.
 *
 * El modelo se carga la primera vez que se activa y se conserva mientras el
 * componente esté montado (apagar y encender la cámara no lo recarga). Al
 * desmontar se cierra y libera su memoria.
 */

import { useCallback, useEffect, useRef, useState } from 'react'
import type { RefObject } from 'react'
import type { HandLandmarker, HandLandmarkerResult } from '@mediapipe/tasks-vision'
import { ClasificadorGestos } from './clasificador'
import { HZ_INFERENCIA } from './config'
import { cargarDetectorManos } from './detectorManos'
import type { Delegado } from './detectorManos'
import type { ParametrosUnEuro } from './suavizado'
import type { EstadoGestual, GestoMano, GestoPrincipal } from './tipos'

export type EstadoModelo = 'sin_cargar' | 'cargando' | 'listo' | 'error'

/** Medidas de una mano para la sección de calibración del panel. */
export interface DetalleMano {
  id: number
  gesto: GestoMano
  pinza: number
  dedos: number
}

export interface EstadisticasSeguimiento {
  /** Manos en el último resultado. */
  manos: number
  /** Inferencias por segundo medidas. */
  hz: number
  /** Duración media de una inferencia, en ms. */
  ms: number
  detalle: DetalleMano[]
  /** Separación suavizada entre palmas (alturas de imagen), o null. */
  separacion: number | null
}

const SIN_DATOS: EstadisticasSeguimiento = { manos: 0, hz: 0, ms: 0, detalle: [], separacion: null }

/**
 * @param gestualExterno ref donde publicar el estado gestual (el puente con la
 *                       escena 3D). Si no se pasa, se usa una interna.
 * @param suavizado      parámetros del filtro One Euro del clasificador; se
 *                       aplican en caliente al cambiar.
 */
export function useSeguimientoManos(
  videoRef: RefObject<HTMLVideoElement | null>,
  activo: boolean,
  gestualExterno?: { current: EstadoGestual | null },
  suavizado?: ParametrosUnEuro,
) {
  const [estadoModelo, setEstadoModelo] = useState<EstadoModelo>('sin_cargar')
  const [errorModelo, setErrorModelo] = useState<string | null>(null)
  const [delegado, setDelegado] = useState<Delegado | null>(null)
  const [estadisticas, setEstadisticas] = useState<EstadisticasSeguimiento>(SIN_DATOS)
  // El gesto principal sube a React solo cuando cambia (no a ritmo de fotograma).
  const [principal, setPrincipal] = useState<GestoPrincipal>('ninguno')
  const detectorRef = useRef<HandLandmarker | null>(null)
  const resultadoRef = useRef<HandLandmarkerResult | null>(null)
  /** Último estado gestual clasificado; lo lee la escena 3D sin pasar por React. */
  const gestualPropio = useRef<EstadoGestual | null>(null)
  const gestualRef = gestualExterno ?? gestualPropio
  const clasificador = useRef<ClasificadorGestos | null>(null)
  clasificador.current ??= new ClasificadorGestos()
  useEffect(() => {
    if (suavizado) clasificador.current?.ajustarSuavizado(suavizado)
  }, [suavizado])
  const montado = useRef(false)

  useEffect(() => {
    montado.current = true
    return () => {
      montado.current = false
      detectorRef.current?.close()
      detectorRef.current = null
    }
  }, [])

  const cargar = useCallback(() => {
    setEstadoModelo('cargando')
    setErrorModelo(null)
    cargarDetectorManos()
      .then(({ detector, delegado: d }) => {
        if (!montado.current) {
          detector.close()
          return
        }
        detectorRef.current = detector
        setDelegado(d)
        setEstadoModelo('listo')
      })
      .catch((e: Error & { causa?: unknown }) => {
        console.error('[gestos] carga del detector', e, e.causa)
        if (!montado.current) return
        setErrorModelo(e.message)
        setEstadoModelo('error')
      })
  }, [])

  // Primera activación: cargar el modelo.
  useEffect(() => {
    if (activo && estadoModelo === 'sin_cargar') cargar()
  }, [activo, estadoModelo, cargar])

  const reintentar = useCallback(() => {
    detectorRef.current?.close()
    detectorRef.current = null
    setEstadoModelo('sin_cargar')
  }, [])

  // Bucle de inferencia: solo con cámara activa y modelo listo.
  useEffect(() => {
    const video = videoRef.current
    if (!activo || estadoModelo !== 'listo' || !video) return

    let parado = false
    let idVideo = 0
    let idAnim = 0
    const periodo = 1000 / HZ_INFERENCIA
    let ultimaInferencia = -Infinity
    let ultimaMarca = 0
    let cuenta = 0
    let sumaMs = 0
    let manos = 0
    let inicioVentana = performance.now()
    let ultimoPrincipal: GestoPrincipal = 'ninguno'
    const conVideoFrame = typeof video.requestVideoFrameCallback === 'function'
    const clasif = clasificador.current!
    clasif.reiniciar()

    const programar = () => {
      if (parado) return
      if (conVideoFrame) idVideo = video.requestVideoFrameCallback(paso)
      else idAnim = requestAnimationFrame(paso)
    }

    const paso = () => {
      if (parado) return
      const ahora = performance.now()
      const detector = detectorRef.current
      // Pequeña tolerancia (2 ms) para no saltarse fotogramas por redondeo.
      if (detector && video.readyState >= 2 && video.videoWidth > 0 && ahora - ultimaInferencia >= periodo - 2) {
        ultimaInferencia = ahora
        // MediaPipe exige marcas de tiempo estrictamente crecientes.
        const marca = Math.max(ahora, ultimaMarca + 1)
        ultimaMarca = marca
        try {
          const t0 = performance.now()
          const r = detector.detectForVideo(video, marca)
          sumaMs += performance.now() - t0
          cuenta++
          manos = r.landmarks.length
          resultadoRef.current = r
          const g = clasif.actualizar(r.landmarks, marca, video.videoWidth / video.videoHeight)
          gestualRef.current = g
          if (g.principal !== ultimoPrincipal) {
            ultimoPrincipal = g.principal
            setPrincipal(g.principal)
          }
        } catch (e) {
          console.error('[gestos] inferencia', e)
          setErrorModelo('La detección de manos falló durante la ejecución.')
          setEstadoModelo('error')
          return
        }
      }
      if (ahora - inicioVentana >= 500) {
        const transcurrido = ahora - inicioVentana
        const g = gestualRef.current
        setEstadisticas({
          manos,
          hz: (cuenta * 1000) / transcurrido,
          ms: cuenta ? sumaMs / cuenta : 0,
          detalle: (g?.manos ?? []).map((m) => ({ id: m.id, gesto: m.gesto, pinza: m.medidas.pinza, dedos: m.medidas.dedos })),
          separacion: g?.separacion ?? null,
        })
        cuenta = 0
        sumaMs = 0
        inicioVentana = ahora
      }
      programar()
    }

    programar()
    return () => {
      parado = true
      if (conVideoFrame && idVideo) video.cancelVideoFrameCallback(idVideo)
      if (idAnim) cancelAnimationFrame(idAnim)
      resultadoRef.current = null
      gestualRef.current = null
      clasif.reiniciar()
      setEstadisticas(SIN_DATOS)
      setPrincipal('ninguno')
    }
  }, [activo, estadoModelo, videoRef, gestualRef])

  return { estadoModelo, errorModelo, delegado, estadisticas, principal, resultadoRef, gestualRef, reintentar }
}
