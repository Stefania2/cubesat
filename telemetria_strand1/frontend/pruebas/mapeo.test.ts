/**
 * Pruebas de la conversión gesto → escena (lib/gestos/mapeo.ts).
 * Comprueban también los SENTIDOS prometidos en los comentarios: mano a la
 * derecha → la cara frontal va a la derecha; mano abajo → la parte superior
 * viene hacia quien mira; separar las manos → acercar.
 */

import { test } from 'node:test'
import assert from 'node:assert/strict'
import { Quaternion, Vector3 } from 'three'
import { distanciaZoom, limitarDesplazamiento, pantallaANdc, rotacionObjetivo } from '../src/lib/gestos/mapeo.ts'

const cerca = (a: number, b: number, tol = 1e-9) => Math.abs(a - b) <= tol

test('pantalla → NDC: centro, esquinas, eje Y invertido y margen', () => {
  assert.deepEqual(pantallaANdc({ x: 0.5, y: 0.5 }, 0.1), { x: 0, y: -0 })
  // Con margen 0,1, el punto 0,1 ya es el borde izquierdo/superior del lienzo.
  const ei = pantallaANdc({ x: 0.1, y: 0.1 }, 0.1)
  assert.ok(cerca(ei.x, -1) && cerca(ei.y, 1))
  const ed = pantallaANdc({ x: 0.9, y: 0.9 }, 0.1)
  assert.ok(cerca(ed.x, 1) && cerca(ed.y, -1))
  // Fuera de la zona útil se recorta, no se sale del lienzo.
  const fuera = pantallaANdc({ x: -0.3, y: 1.4 }, 0.1)
  assert.ok(cerca(fuera.x, -1) && cerca(fuera.y, -1))
})

test('rotación: mano a la derecha → la cara frontal (+Z) gira hacia +X', () => {
  const q = rotacionObjetivo(new Quaternion(), { x: 0.25, y: 0 }, 1, { horizontal: true, vertical: true }, new Vector3(1, 0, 0))
  const frente = new Vector3(0, 0, 1).applyQuaternion(q)
  assert.ok(frente.x > 0.7, `frente ${frente.toArray()}`)
  // Media imagen con sensibilidad 1 = π/2.
  const q2 = rotacionObjetivo(new Quaternion(), { x: 0.5, y: 0 }, 1, { horizontal: true, vertical: true }, new Vector3(1, 0, 0))
  assert.ok(cerca(new Quaternion().angleTo(q2), Math.PI / 2, 1e-6))
})

test('rotación: mano hacia abajo → la parte superior (+Y) viene hacia la cámara (+Z)', () => {
  const q = rotacionObjetivo(new Quaternion(), { x: 0, y: 0.25 }, 1, { horizontal: true, vertical: true }, new Vector3(1, 0, 0))
  const arriba = new Vector3(0, 1, 0).applyQuaternion(q)
  assert.ok(arriba.z > 0.7, `arriba ${arriba.toArray()}`)
})

test('rotación: los ejes se pueden desactivar y la sensibilidad escala el giro', () => {
  const sinVertical = rotacionObjetivo(new Quaternion(), { x: 0, y: 0.3 }, 1, { horizontal: true, vertical: false }, new Vector3(1, 0, 0))
  assert.ok(cerca(new Quaternion().angleTo(sinVertical), 0, 1e-9))
  const doble = rotacionObjetivo(new Quaternion(), { x: 0.1, y: 0 }, 2, { horizontal: true, vertical: true }, new Vector3(1, 0, 0))
  assert.ok(cerca(new Quaternion().angleTo(doble), 0.2 * Math.PI, 1e-6))
})

test('rotación: parte de la orientación de inicio (embrague)', () => {
  const inicio = new Quaternion().setFromAxisAngle(new Vector3(0, 1, 0), 1)
  const q = rotacionObjetivo(inicio, { x: 0, y: 0 }, 1, { horizontal: true, vertical: true }, new Vector3(1, 0, 0))
  assert.ok(cerca(q.angleTo(inicio), 0, 1e-9))
})

test('zoom: separar las manos acerca, juntarlas aleja, con límites', () => {
  assert.ok(cerca(distanciaZoom(8, 0.5, 1, 1, 3, 22), 4))
  assert.ok(cerca(distanciaZoom(8, 0.5, 0.25, 1, 3, 22), 16))
  assert.equal(distanciaZoom(8, 0.5, 5, 1, 3, 22), 3)
  assert.equal(distanciaZoom(8, 0.5, 0.01, 1, 3, 22), 22)
  // Separación nula o negativa: no hay zoom.
  assert.equal(distanciaZoom(8, 0, 0.3, 1, 3, 22), 8)
})

test('límites: el desplazamiento se recorta eje por eje', () => {
  const lim = { min: [-0.6, -0.6, 0] as [number, number, number], max: [0.6, 0.6, 0.8] as [number, number, number] }
  const r = limitarDesplazamiento(new Vector3(2, -0.1, -1), lim)
  assert.deepEqual(r.toArray(), [0.6, -0.1, 0])
})
