/**
 * Satélite virtual en 3D. La orientación sigue los ángulos SIMULADOS del ADCS;
 * los paneles brillan con Sol, la antena emite cuando hay bajada y las luces
 * de cada subsistema toman el color de su estado. Es el gemelo del
 * laboratorio, no un modelo de fabricación de STRaND-1.
 */
import { Canvas, useFrame } from '@react-three/fiber'
import { OrbitControls, Stars } from '@react-three/drei'
import { useMemo, useRef } from 'react'
import type { Group, Mesh, MeshStandardMaterial } from 'three'
import { MathUtils } from 'three'
import { HEX } from './Indicador'
import type { Tono } from './Indicador'


export interface EstadoVisual {
  roll: number; pitch: number; yaw: number
  sol: boolean
  bajada: boolean
  subsistemas: { id: string; tono: Tono }[]
}

function Panel({ lado, sol }: { lado: 1 | -1; sol: boolean }) {
  const celdas = useMemo(() => {
    const out: [number, number][] = []
    for (let f = 0; f < 6; f++) for (let c = 0; c < 2; c++) out.push([c * 0.48 - 0.24, f * 0.49 - 1.225])
    return out
  }, [])
  return (
    <group position={[lado * 1.08, 0, 0]}>
      <mesh><boxGeometry args={[1.02, 3.0, 0.04]} /><meshStandardMaterial color="#9aa5b4" metalness={0.5} roughness={0.4} /></mesh>
      {celdas.flatMap(([x, y], i) => [0.025, -0.025].map((z) => (
        <mesh key={`${i}${z}`} position={[x, y, z]}>
          <boxGeometry args={[0.44, 0.45, 0.01]} />
          <meshStandardMaterial color="#2652c4" metalness={0.5} roughness={0.3} emissive={sol ? '#2f6bff' : '#0a1640'}
                                emissiveIntensity={sol ? 0.55 : 0.2} />
        </mesh>
      )))}
    </group>
  )
}

function Antena({ s, bajada }: { s: 1 | -1; bajada: boolean }) {
  const mat = useRef<MeshStandardMaterial>(null)
  useFrame(({ clock }) => {
    if (mat.current) mat.current.emissiveIntensity = bajada ? 1.2 + Math.sin(clock.elapsedTime * 8) * 0.8 : 0.05
  })
  return (
    <mesh position={[s * 0.25, 1.7 + 0.9, 0]} rotation={[0, 0, s * -0.25]}>
      <cylinderGeometry args={[0.014, 0.014, 1.8, 6]} />
      <meshStandardMaterial ref={mat} color="#e5e7eb" emissive="#60a5fa" metalness={0.7} roughness={0.25} />
    </mesh>
  )
}

function Ondas({ activo }: { activo: boolean }) {
  const anillos = useRef<(Mesh | null)[]>([])
  useFrame(({ clock }) => {
    anillos.current.forEach((m, i) => {
      if (!m) return
      const f = ((clock.elapsedTime * 0.6 + i / 3) % 1)
      m.scale.setScalar(0.3 + f * 2.6)
      ;(m.material as MeshStandardMaterial).opacity = activo ? (1 - f) * 0.5 : 0
    })
  })
  return (
    <group position={[0, 3.6, 0]} rotation={[Math.PI / 2, 0, 0]}>
      {[0, 1, 2].map((i) => (
        <mesh key={i} ref={(m) => { anillos.current[i] = m }}>
          <torusGeometry args={[0.5, 0.012, 6, 48]} />
          <meshStandardMaterial color="#60a5fa" emissive="#60a5fa" emissiveIntensity={1.5} transparent opacity={0} />
        </mesh>
      ))}
    </group>
  )
}

function CubeSat({ e }: { e: EstadoVisual }) {
  const g = useRef<Group>(null)
  useFrame((_, dt) => {
    if (!g.current) return
    const r = MathUtils.degToRad
    // Interpolación suave hacia la actitud simulada (los datos llegan a 1 Hz).
    const k = 1 - Math.exp(-dt * 3)
    const obj = [r(e.pitch) + 0.35, r(e.yaw), r(e.roll) - 0.3]
    g.current.rotation.x = MathUtils.lerp(g.current.rotation.x, obj[0], k)
    g.current.rotation.y = angLerp(g.current.rotation.y, obj[1], k)
    g.current.rotation.z = MathUtils.lerp(g.current.rotation.z, obj[2], k)
  })
  return (
    <group ref={g} scale={0.9}>
      <mesh><boxGeometry args={[1, 3.4, 1]} /><meshStandardMaterial color="#aab4c3" metalness={0.45} roughness={0.4} /></mesh>
      {[[-1, -1], [1, -1], [-1, 1], [1, 1]].map(([sx, sz], i) => (
        <mesh key={i} position={[sx * 0.5, 0, sz * 0.5]}><boxGeometry args={[0.08, 3.46, 0.08]} />
          <meshStandardMaterial color="#d6dce4" metalness={0.7} roughness={0.25} /></mesh>
      ))}
      {[-0.567, 0.567].map((y) => (
        <mesh key={y} position={[0, y, 0]}><boxGeometry args={[1.02, 0.03, 1.02]} /><meshStandardMaterial color="#5b6678" /></mesh>
      ))}
      {/* Panel de estado de subsistemas en la cara frontal */}
      {e.subsistemas.map((s, i) => {
        const y = 1.15 - i * 0.55
        return (
          <group key={s.id} position={[0, y, 0.51]}>
            <mesh><boxGeometry args={[0.7, 0.36, 0.02]} /><meshStandardMaterial color="#0b1220" /></mesh>
            <mesh position={[-0.22, 0, 0.015]}>
              <sphereGeometry args={[0.07, 12, 12]} />
              <meshStandardMaterial color={HEX[s.tono]} emissive={HEX[s.tono]} emissiveIntensity={1.6} />
            </mesh>
          </group>
        )
      })}
      <Panel lado={1} sol={e.sol} />
      <Panel lado={-1} sol={e.sol} />
      <Antena s={1} bajada={e.bajada} />
      <Antena s={-1} bajada={e.bajada} />
      <Ondas activo={e.bajada} />
    </group>
  )
}

function angLerp(a: number, b: number, k: number) {
  const d = ((b - a + Math.PI) % (2 * Math.PI) + 2 * Math.PI) % (2 * Math.PI) - Math.PI
  return a + d * k
}

export function Satelite3D({ estado }: { estado: EstadoVisual }) {
  return (
    <Canvas camera={{ position: [4.5, 2.5, 7.5], fov: 40 }} dpr={[1, 2]} gl={{ alpha: true }}>
      <ambientLight intensity={0.55} />
      <hemisphereLight args={['#dbeafe', '#0b1220', 0.6]} />
      {/* El «Sol» se apaga en eclipse: la escena se oscurece igual que el satélite. */}
      <directionalLight position={[6, 4, 5]} intensity={estado.sol ? 3 : 0.25} />
      <directionalLight position={[-5, -2, -4]} intensity={0.8} color="#7dd3fc" />
      <Stars radius={50} depth={30} count={1500} factor={3} saturation={0} fade speed={0.3} />
      <CubeSat e={estado} />
      <OrbitControls enablePan={false} minDistance={5} maxDistance={16} />
    </Canvas>
  )
}
