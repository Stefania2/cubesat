/**
 * Escena decorativa de la portada: un CubeSat 3U con los paneles y las antenas
 * desplegados, flotando sobre un campo de estrellas. Gira despacio y se inclina
 * hacia el puntero. Es solo ambientación: no muestra ningún dato ni orientación
 * real (STRaND-1 no transmite su actitud). El modelo con datos es el del gemelo.
 */
import { Canvas, useFrame } from '@react-three/fiber'
import { Stars } from '@react-three/drei'
import { useMemo, useRef } from 'react'
import type { Group } from 'three'
import { MathUtils } from 'three'

const quieto = typeof window !== 'undefined' && window.matchMedia?.('(prefers-reduced-motion: reduce)').matches

/** Panel solar de 3 × 1 (unidades de 10 cm) con su rejilla de celdas. */
function Panel({ lado }: { lado: 1 | -1 }) {
  const celdas = useMemo(() => {
    const out: [number, number][] = []
    for (let f = 0; f < 6; f++) for (let c = 0; c < 2; c++) out.push([c * 0.48 - 0.24, f * 0.49 - 1.225])
    return out
  }, [])
  return (
    <group position={[lado * 1.08, 0, 0]}>
      <mesh>
        <boxGeometry args={[1.02, 3.0, 0.04]} />
        <meshStandardMaterial color="#c7ced8" metalness={0.5} roughness={0.4} />
      </mesh>
      {/* Celdas por las dos caras: al girar nunca se ve un reverso vacío. */}
      {celdas.flatMap(([x, y], i) => [0.025, -0.025].map((z) => (
        <mesh key={`${i}${z}`} position={[x, y, z]}>
          <boxGeometry args={[0.44, 0.45, 0.01]} />
          <meshStandardMaterial color="#2652c4" metalness={0.5} roughness={0.3} emissive="#10287a" emissiveIntensity={0.5} />
        </mesh>
      )))}
    </group>
  )
}

function CubeSat() {
  const giro = useRef<Group>(null)
  const inclinacion = useRef<Group>(null)

  useFrame((estado, dt) => {
    if (!giro.current || !inclinacion.current) return
    if (!quieto) {
      giro.current.rotation.y += dt * 0.18
      giro.current.position.y = Math.sin(estado.clock.elapsedTime * 0.6) * 0.12
    }
    // Se inclina suavemente hacia el puntero.
    const { x, y } = estado.pointer
    inclinacion.current.rotation.x = MathUtils.damp(inclinacion.current.rotation.x, -y * 0.3 + 0.25, 3, dt)
    inclinacion.current.rotation.z = MathUtils.damp(inclinacion.current.rotation.z, -x * 0.25 - 0.3, 3, dt)
  })

  return (
    <group ref={inclinacion} scale={0.95}>
      <group ref={giro}>
        {/* Chasis 3U: 1 × 3,4 × 1 */}
        <mesh>
          <boxGeometry args={[1, 3.4, 1]} />
          <meshStandardMaterial color="#aab4c3" metalness={0.45} roughness={0.4} />
        </mesh>
        {/* Rieles de las aristas */}
        {[[-1, -1], [1, -1], [-1, 1], [1, 1]].map(([sx, sz], i) => (
          <mesh key={i} position={[sx * 0.5, 0, sz * 0.5]}>
            <boxGeometry args={[0.08, 3.46, 0.08]} />
            <meshStandardMaterial color="#d6dce4" metalness={0.7} roughness={0.25} />
          </mesh>
        ))}
        {/* Separación entre las tres unidades */}
        {[-0.567, 0.567].map((y) => (
          <mesh key={y} position={[0, y, 0]}>
            <boxGeometry args={[1.02, 0.03, 1.02]} />
            <meshStandardMaterial color="#5b6678" />
          </mesh>
        ))}
        {/* Celdas en las caras del cuerpo */}
        {[0.505, -0.505].map((z) => (
          <mesh key={z} position={[0, 0.1, z]}>
            <boxGeometry args={[0.78, 2.6, 0.01]} />
            <meshStandardMaterial color="#2652c4" metalness={0.5} roughness={0.3} emissive="#10287a" emissiveIntensity={0.45} />
          </mesh>
        ))}
        <Panel lado={1} />
        <Panel lado={-1} />
        {/* Antenas monopolo */}
        {[1, -1].map((s) => (
          <mesh key={s} position={[s * 0.25, 1.7 + 0.9, 0]} rotation={[0, 0, s * -0.25]}>
            <cylinderGeometry args={[0.012, 0.012, 1.8, 6]} />
            <meshStandardMaterial color="#e5e7eb" metalness={0.8} roughness={0.2} />
          </mesh>
        ))}
        {/* Baliza */}
        <mesh position={[0, 1.72, 0]}>
          <boxGeometry args={[0.16, 0.06, 0.16]} />
          <meshStandardMaterial color="#fc3d21" emissive="#fc3d21" emissiveIntensity={1.4} />
        </mesh>
      </group>
    </group>
  )
}

export function SateliteHero() {
  return (
    <Canvas
      camera={{ position: [0, 0.3, 11], fov: 40 }}
      dpr={[1, 2]}
      gl={{ alpha: true, antialias: true }}
      aria-hidden
    >
      <ambientLight intensity={1.0} />
      <hemisphereLight args={['#dbeafe', '#0b1220', 0.8]} />
      <directionalLight position={[5, 4, 6]} intensity={3} />
      <directionalLight position={[-6, 2, 4]} intensity={1.2} />
      <directionalLight position={[-6, -2, -4]} intensity={1.2} color="#7dd3fc" />
      <Stars radius={60} depth={40} count={1800} factor={3} saturation={0} fade speed={quieto ? 0 : 0.4} />
      <CubeSat />
    </Canvas>
  )
}
