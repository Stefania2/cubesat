/**
 * Pruebas del clasificador de gestos y del filtro One Euro.
 *
 *   npm test          (node --test, sin dependencias: Node ≥ 22.18 quita los tipos)
 *
 * Las manos son SINTÉTICAS, construidas con proporciones anatómicas típicas
 * (palma = 1; falanges 0,45 / 0,27 / 0,2). Verifican la lógica (histéresis,
 * confirmación, gracia, asociación, espejo, suavizado), no la calibración con
 * manos reales, que se hace en vivo con las medidas del panel.
 */

import { test } from 'node:test'
import assert from 'node:assert/strict'
import { ClasificadorGestos, PARAMETROS_POR_OMISION, medir } from '../src/lib/gestos/clasificador.ts'
import { FiltroUnEuro } from '../src/lib/gestos/suavizado.ts'

type P = { x: number; y: number; z: number; visibility: number }
const ASPECTO = 4 / 3
const DT = 1000 / 24 // un fotograma de inferencia a 24 Hz

interface OpcionesMano {
  cx?: number // posición de la muñeca en la imagen CRUDA (sin espejo)
  cy?: number
  L?: number // longitud de palma en alturas de imagen
  dedos?: ('ext' | 'flex')[] // índice, medio, anular, meñique
  pinza?: number | null // distancia pulgar–índice en longitudes de palma (null = pulgar abierto)
}

/** 21 puntos de una mano vista de frente, dedos hacia arriba. */
function mano({ cx = 0.5, cy = 0.8, L = 0.18, dedos = ['ext', 'ext', 'ext', 'ext'], pinza = null }: OpcionesMano = {}): P[] {
  // Trabajo en «alturas de imagen» con origen en la muñeca; y negativa = arriba.
  const pt = (u: number, v: number): P => ({ x: cx + (u * L) / ASPECTO, y: cy + v * L, z: 0, visibility: 1 })
  const puntos: [number, number][] = new Array(21)
  puntos[0] = [0, 0]
  const angulos = [-0.25, -0.08, 0.08, 0.25]
  const largoPalma = [1, 1, 0.97, 0.88]
  angulos.forEach((a, k) => {
    const dir: [number, number] = [Math.sin(a), -Math.cos(a)]
    const mcp: [number, number] = [dir[0] * largoPalma[k], dir[1] * largoPalma[k]]
    const base = 5 + 4 * k
    const en = (f: number): [number, number] => [mcp[0] + dir[0] * f, mcp[1] + dir[1] * f]
    puntos[base] = mcp
    if (dedos[k] === 'ext') {
      puntos[base + 1] = en(0.45); puntos[base + 2] = en(0.72); puntos[base + 3] = en(0.92)
    } else {
      // Enroscado: la punta vuelve hacia la palma.
      puntos[base + 1] = en(0.3); puntos[base + 2] = en(0.1); puntos[base + 3] = en(-0.25)
    }
  })
  // Pulgar abierto hacia un lado.
  puntos[1] = [-0.3, -0.3]; puntos[2] = [-0.55, -0.55]; puntos[3] = [-0.75, -0.75]; puntos[4] = [-0.9, -0.95]
  if (pinza !== null) {
    // Índice semiflexionado; el pulgar se cierra hasta quedar a `pinza` de su punta.
    const a = angulos[0]
    const dir: [number, number] = [Math.sin(a), -Math.cos(a)]
    const mcp = puntos[5]
    puntos[6] = [mcp[0] + dir[0] * 0.45, mcp[1] + dir[1] * 0.45]
    const punta: [number, number] = [puntos[6][0] - 0.35, puntos[6][1] + 0.1]
    puntos[7] = [(puntos[6][0] + punta[0]) / 2, (puntos[6][1] + punta[1]) / 2 - 0.05]
    puntos[8] = punta
    puntos[4] = [punta[0] - pinza, punta[1]]
    puntos[3] = [punta[0] - pinza - 0.15, punta[1] + 0.15]
  }
  return puntos.map(([u, v]) => pt(u, v))
}

/** Alimenta `n` fotogramas iguales y devuelve el último estado. */
function alimentar(c: ClasificadorGestos, manos: P[][], n: number, t0: number) {
  let estado = c.actualizar(manos, t0, ASPECTO)
  for (let i = 1; i < n; i++) estado = c.actualizar(manos, t0 + i * DT, ASPECTO)
  return { estado, t: t0 + (n - 1) * DT }
}

test('las medidas sintéticas caen donde deben', () => {
  const abierta = medir(mano(), ASPECTO)
  assert.ok(abierta.razonesDedos.every((r) => r > PARAMETROS_POR_OMISION.dedoEntra), `dedos ${abierta.razonesDedos}`)
  assert.ok(abierta.razonPinza > PARAMETROS_POR_OMISION.pinzaSale)
  const puno = medir(mano({ dedos: ['flex', 'flex', 'flex', 'flex'] }), ASPECTO)
  assert.ok(puno.razonesDedos.every((r) => r < PARAMETROS_POR_OMISION.dedoSale), `dedos ${puno.razonesDedos}`)
  const pinza = medir(mano({ pinza: 0.1 }), ASPECTO)
  assert.ok(Math.abs(pinza.razonPinza - 0.1) < 1e-9)
  assert.ok(pinza.razonIndice > PARAMETROS_POR_OMISION.indiceMinimoPinza, `índice ${pinza.razonIndice}`)
  // La escala no depende de la distancia a la cámara.
  const lejos = medir(mano({ L: 0.08, pinza: 0.1 }), ASPECTO)
  assert.ok(Math.abs(lejos.razonPinza - 0.1) < 1e-9)
})

test('reconoce mano abierta, puño y pinza tras la confirmación', () => {
  for (const [opciones, esperado] of [
    [{}, 'abierta'],
    [{ dedos: ['flex', 'flex', 'flex', 'flex'] }, 'puno'],
    [{ pinza: 0.1 }, 'pinza'],
  ] as const) {
    const c = new ClasificadorGestos()
    const { estado } = alimentar(c, [mano(opciones as OpcionesMano)], 12, 0)
    assert.equal(estado.manos.length, 1)
    assert.equal(estado.manos[0].gesto, esperado)
    assert.equal(estado.principal, esperado)
  }
})

test('un gesto no se acepta antes del tiempo de confirmación', () => {
  const c = new ClasificadorGestos()
  let { t } = alimentar(c, [mano()], 10, 0)
  // Un solo fotograma de pinza en medio de una mano abierta: se ignora.
  let e = c.actualizar([mano({ pinza: 0.1 })], (t += DT), ASPECTO)
  assert.equal(e.manos[0].gesto, 'abierta')
  e = c.actualizar([mano()], (t += DT), ASPECTO)
  e = c.actualizar([mano()], (t += DT), ASPECTO)
  assert.equal(e.manos[0].gesto, 'abierta')
})

test('histéresis: un valor entre los dos umbrales no cambia el estado', () => {
  const { pinzaEntra, pinzaSale } = PARAMETROS_POR_OMISION
  const intermedio = (pinzaEntra + pinzaSale) / 2
  // Sin pinza previa, rondar el valor intermedio nunca la activa.
  const c1 = new ClasificadorGestos()
  const r1 = alimentar(c1, [mano({ pinza: intermedio })], 30, 0)
  assert.notEqual(r1.estado.manos[0].gesto, 'pinza')
  // Con pinza activa, el mismo valor no la suelta.
  const c2 = new ClasificadorGestos()
  const { t } = alimentar(c2, [mano({ pinza: 0.1 })], 10, 0)
  const r2 = alimentar(c2, [mano({ pinza: intermedio })], 30, t + DT)
  assert.equal(r2.estado.manos[0].gesto, 'pinza')
})

test('histéresis: ruido alrededor del umbral de entrada no hace parpadear la pinza', () => {
  const c = new ClasificadorGestos()
  let semilla = 7
  const azar = () => ((semilla = (semilla * 16807) % 2147483647) / 2147483647)
  let cambios = 0
  let previo = ''
  for (let i = 0; i < 200; i++) {
    // ±0,06 alrededor de 0,25: cruza el umbral de entrada constantemente.
    const r = PARAMETROS_POR_OMISION.pinzaEntra + (azar() - 0.5) * 0.12
    const g = c.actualizar([mano({ pinza: r })], i * DT, ASPECTO).manos[0].gesto
    if (g !== previo) cambios++
    previo = g
  }
  // Al entrar una vez, el ruido nunca supera 0,40: no vuelve a salir.
  assert.ok(cambios <= 2, `cambios de gesto: ${cambios}`)
})

test('soltar la pinza exige más tiempo que entrar', () => {
  const c = new ClasificadorGestos()
  let { t } = alimentar(c, [mano({ pinza: 0.1 })], 10, 0)
  const { confirmarMs, soltarPinzaMs } = PARAMETROS_POR_OMISION
  const soltarEn = confirmarMs.abierta + soltarPinzaMs
  let ultimoPinza = 0
  const inicio = t + DT
  for (let i = 0; i < 20; i++) {
    t += DT
    if (c.actualizar([mano()], t, ASPECTO).manos[0].gesto === 'pinza') ultimoPinza = t
  }
  assert.ok(ultimoPinza - inicio >= soltarEn - DT, `pinza mantenida ${ultimoPinza - inicio} ms`)
})

test('gracia: una mano que falta un instante conserva su id y su gesto', () => {
  const c = new ClasificadorGestos()
  let { estado, t } = alimentar(c, [mano({ pinza: 0.1 })], 10, 0)
  const id = estado.manos[0].id
  estado = c.actualizar([], (t += DT), ASPECTO) // un fotograma sin detección
  assert.equal(estado.manos.length, 1)
  assert.equal(estado.manos[0].vista, false)
  assert.equal(estado.manos[0].gesto, 'pinza')
  estado = c.actualizar([mano({ pinza: 0.1 })], (t += DT), ASPECTO)
  assert.equal(estado.manos[0].id, id)
  // Pasada la gracia, se pierde.
  estado = c.actualizar([], (t += PARAMETROS_POR_OMISION.graciaMs + 1), ASPECTO)
  assert.equal(estado.manos.length, 0)
  assert.equal(estado.principal, 'ninguno')
})

test('dos manos: ids estables aunque MediaPipe las entregue en otro orden', () => {
  const c = new ClasificadorGestos()
  const izq = mano({ cx: 0.25 })
  const der = mano({ cx: 0.75 })
  let { estado, t } = alimentar(c, [izq, der], 8, 0)
  const idPorX = new Map(estado.manos.map((m) => [Math.round(m.palma.x * 10), m.id]))
  estado = c.actualizar([der, izq], (t += DT), ASPECTO)
  for (const m of estado.manos) assert.equal(m.id, idPorX.get(Math.round(m.palma.x * 10)))
})

test('dos manos abiertas: gesto «dos_manos» y separación que sigue a las manos', () => {
  const c = new ClasificadorGestos()
  const separar = (dx: number) => [mano({ cx: 0.5 - dx }), mano({ cx: 0.5 + dx })]
  let { estado, t } = alimentar(c, separar(0.15), 15, 0)
  assert.equal(estado.principal, 'dos_manos')
  const cerca = estado.separacion!
  // Separación real entre palmas: 2·dx en x de imagen → ×aspecto en alturas.
  assert.ok(Math.abs(cerca - 0.3 * ASPECTO) < 0.01, `separación ${cerca}`)
  ;({ estado } = alimentar(c, separar(0.3), 15, t + DT))
  assert.ok(estado.separacion! > cerca + 0.3, `separación ${estado.separacion}`)
})

test('una pinza con dos manos manda sobre el zoom', () => {
  const c = new ClasificadorGestos()
  const { estado } = alimentar(c, [mano({ cx: 0.25 }), mano({ cx: 0.75, pinza: 0.1 })], 12, 0)
  assert.equal(estado.principal, 'pinza')
})

test('dos puños: gesto propio, distinto del puño de una mano (que restablece)', () => {
  const puno = { dedos: ['flex', 'flex', 'flex', 'flex'] } as OpcionesMano
  const c = new ClasificadorGestos()
  const { estado } = alimentar(c, [mano({ ...puno, cx: 0.25 }), mano({ ...puno, cx: 0.75 })], 15, 0)
  assert.equal(estado.principal, 'dos_punos')
  // Un puño y una mano abierta no es «dos_punos» ni «puno».
  const c2 = new ClasificadorGestos()
  const r2 = alimentar(c2, [mano({ ...puno, cx: 0.25 }), mano({ cx: 0.75 })], 15, 0)
  assert.equal(r2.estado.principal, 'ninguno')
  // Un puño solo sigue siendo «puno».
  const c3 = new ClasificadorGestos()
  assert.equal(alimentar(c3, [mano(puno)], 15, 0).estado.principal, 'puno')
})

test('espejo: una mano a la izquierda de la imagen cruda aparece a la derecha', () => {
  const c = new ClasificadorGestos()
  const { estado } = alimentar(c, [mano({ cx: 0.2 })], 3, 0)
  assert.ok(estado.manos[0].palma.x > 0.7, `x ${estado.manos[0].palma.x}`)
})

test('One Euro: quita el temblor en reposo y sigue un movimiento con poco retardo', () => {
  let semilla = 11
  const azar = () => ((semilla = (semilla * 16807) % 2147483647) / 2147483647 - 0.5)
  // Reposo con ruido de ±0,01.
  const f = new FiltroUnEuro()
  const crudo: number[] = []
  const filtrado: number[] = []
  for (let i = 0; i < 240; i++) {
    const x = 0.5 + azar() * 0.02
    crudo.push(x)
    filtrado.push(f.filtrar1(x, i * DT))
  }
  const desv = (v: number[]) => {
    const s = v.slice(48)
    const m = s.reduce((a, b) => a + b, 0) / s.length
    return Math.sqrt(s.reduce((a, b) => a + (b - m) ** 2, 0) / s.length)
  }
  assert.ok(desv(filtrado) < desv(crudo) / 3, `desviación ${desv(filtrado)} vs ${desv(crudo)}`)
  // Rampa rápida (0,8 por segundo): el retardo se queda en unos pocos fotogramas.
  const g = new FiltroUnEuro()
  let error = 0
  for (let i = 0; i < 48; i++) {
    const x = (0.8 * i * DT) / 1000
    error = x - g.filtrar1(x, i * DT)
  }
  const retardoMs = (error / 0.8) * 1000
  assert.ok(retardoMs < 100, `retardo ${retardoMs.toFixed(0)} ms`)
})
