"use client"

import * as THREE from "three"
import { useMemo, useRef } from "react"
import { useFrame, useThree } from "@react-three/fiber"
import { MeshReflectorMaterial } from "@react-three/drei"
import { FLOOR, scroll, travel } from "./store"

/*
 * The studio he stands in, after the reference: a seamless deep-red backdrop that glows in the
 * middle of the frame and falls away to near-black at the edges, a glossy red
 * floor that softly mirrors him and fades into the backdrop, white light bars floating at
 * every depth, and dust in the air.
 */

function rand(seed: number) {
  return () => {
    seed = (seed * 16807) % 2147483647
    return (seed - 1) / 2147483646
  }
}

/**
 * Screen-space backdrop: a radial red glow and vignette, wherever the camera points.
 * The sphere rides on the camera so it never falls past the far plane, however far back the shot is.
 */
export function Backdrop() {
  const { size } = useThree()
  const mesh = useRef<THREE.Mesh>(null)
  const uniforms = useMemo(() => ({ uTime: { value: 0 }, uRes: { value: new THREE.Vector2(1, 1) } }), [])
  useFrame((state, dt) => {
    uniforms.uTime.value += dt
    uniforms.uRes.value.set(state.gl.domElement.width, state.gl.domElement.height)
    mesh.current?.position.copy(state.camera.position)
  })
  return (
    <mesh ref={mesh} renderOrder={-10} frustumCulled={false}>
      <sphereGeometry args={[60, 32, 16]} />
      <shaderMaterial
        key={size.width}
        side={THREE.BackSide}
        depthWrite={false}
        fog={false}
        uniforms={uniforms}
        vertexShader="void main(){ gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.0); }"
        fragmentShader={`
          uniform float uTime;
          uniform vec2 uRes;
          float hash(vec2 p){ return fract(sin(dot(p, vec2(12.9898, 78.233))) * 43758.5453); }
          // The loading screen's studio red, stop for stop, so the hand-off from the loader is exact:
          // radial-gradient(85% 70% at 50% 42%, #9e0a14 0%, #6b0510 38%, #170306 78%, #070709 100%).
          // Mixed in sRGB like CSS does, then turned linear because the composer's output pass
          // converts back to sRGB (without this the reds came out lifted and pink).
          vec3 toLinear(vec3 c){ return mix(c / 12.92, pow((c + 0.055) / 1.055, vec3(2.4)), step(0.04045, c)); }
          void main(){
            vec2 uv = gl_FragCoord.xy / uRes;
            float d = length(vec2((uv.x - 0.5) / 0.85, (uv.y - 0.58) / 0.70));
            vec3 s0 = vec3(158.0, 10.0, 20.0) / 255.0;
            vec3 s1 = vec3(107.0, 5.0, 16.0) / 255.0;
            vec3 s2 = vec3(23.0, 3.0, 6.0) / 255.0;
            vec3 s3 = vec3(7.0, 7.0, 9.0) / 255.0;
            vec3 c = mix(s0, s1, clamp(d / 0.38, 0.0, 1.0));
            c = mix(c, s2, clamp((d - 0.38) / 0.40, 0.0, 1.0));
            c = mix(c, s3, clamp((d - 0.78) / 0.22, 0.0, 1.0));
            // No film grain (the rest of the site has none): only a still, sub-visible dither of
            // about one 8-bit step, added in sRGB so it stays that small in the dark edges
            c += (hash(gl_FragCoord.xy) - 0.5) / 255.0;
            gl_FragColor = vec4(toLinear(max(c, 0.0)), 1.0);
          }
        `}
      />
    </mesh>
  )
}

/** Radial alpha so the floor fades into the backdrop instead of ending at a hard edge. */
function floorFade() {
  const c = document.createElement("canvas")
  c.width = c.height = 256
  const g = c.getContext("2d")!
  const gr = g.createRadialGradient(128, 128, 0, 128, 128, 128)
  gr.addColorStop(0, "#fff")
  gr.addColorStop(0.45, "#ddd")
  gr.addColorStop(1, "#000")
  g.fillStyle = gr
  g.fillRect(0, 0, 256, 256)
  return new THREE.CanvasTexture(c)
}

/** Worn studio-floor finish: faint speckle, scuffs and panel seams, so you can see it move under him. */
function floorWear() {
  const c = document.createElement("canvas")
  c.width = c.height = 512
  const g = c.getContext("2d")!
  const r = rand(41)
  g.fillStyle = "rgb(205,205,205)"
  g.fillRect(0, 0, 512, 512)
  for (let i = 0; i < 9000; i++) {
    const v = 150 + r() * 105
    g.fillStyle = `rgba(${v},${v},${v},0.5)`
    g.fillRect(r() * 512, r() * 512, 1 + r() * 2, 1 + r() * 2)
  }
  g.strokeStyle = "rgba(120,120,120,0.35)"
  for (let i = 0; i < 70; i++) {
    const x = r() * 512
    const y = r() * 512
    const a = r() * Math.PI
    const len = 10 + r() * 60
    g.lineWidth = 0.6 + r() * 1.4
    g.beginPath()
    g.moveTo(x, y)
    g.lineTo(x + Math.cos(a) * len, y + Math.sin(a) * len)
    g.stroke()
  }
  g.fillStyle = "rgba(90,90,90,0.55)"
  g.fillRect(0, 0, 512, 3)
  g.fillRect(0, 0, 3, 512)
  const t = new THREE.CanvasTexture(c)
  t.wrapS = t.wrapT = THREE.RepeatWrapping
  t.colorSpace = THREE.SRGBColorSpace
  t.anisotropy = 8
  return t
}

const FLOOR_R = 34
/** Floor finish tiles across the floor's diameter. */
const FLOOR_TILES = 12

/** Glossy red studio floor: a soft, blurred mirror of him and the light bars, travelling under his boots. */
export function StudioFloor() {
  const { size } = useThree()
  const fade = useMemo(() => floorFade(), [])
  const wear = useMemo(() => {
    const t = floorWear()
    t.repeat.set(FLOOR_TILES, FLOOR_TILES)
    return t
  }, [])
  useFrame(() => {
    // Keep the finish locked to the world as it travels with his planted boot
    wear.offset.y = (FLOOR_TILES * travel.z) / (FLOOR_R * 2)
  })
  return (
    <mesh rotation={[-Math.PI / 2, 0, 0]} position={[0, FLOOR, 0]} receiveShadow>
      <circleGeometry args={[FLOOR_R, 64]} />
      <MeshReflectorMaterial
        map={wear}
        alphaMap={fade}
        transparent
        resolution={size.width < 700 ? 512 : 1024}
        blur={[260, 80]}
        mixBlur={0.9}
        mixStrength={3.2}
        mixContrast={1.1}
        mirror={0.6}
        roughness={0.55}
        metalness={0.3}
        color="#7a0a12"
        depthScale={0}
      />
    </mesh>
  )
}

/** White light bars hanging in the air at every depth, drifting and turning slowly. */
export function LightBars() {
  const group = useRef<THREE.Group>(null)
  const bars = useMemo(() => {
    const r = rand(17)
    return Array.from({ length: 16 }, () => {
      // Keep them off the line between the face-shot cameras and his head
      let x = (r() - 0.5) * 16
      const z = -9 + r() * 10
      if (z > -1.5 && Math.abs(x) < 2.2) x = Math.sign(x || 1) * (2.2 + r() * 3)
      return {
        pos: new THREE.Vector3(x, -4 + r() * 9, z),
        rot: new THREE.Euler(r() * Math.PI, r() * Math.PI, r() * Math.PI),
        len: 1.4 + r() * 3.2,
        spin: (r() - 0.5) * 0.25,
        bob: r() * Math.PI * 2,
      }
    })
  }, [])
  const mat = useMemo(() => new THREE.MeshBasicMaterial({ color: new THREE.Color(2.4, 2.3, 2.3), toneMapped: false }), [])
  useFrame((state) => {
    const t = state.clock.elapsedTime
    group.current?.children.forEach((m, i) => {
      const b = bars[i]
      // They travel with the floor as he walks, wrapping round; bars near the middle stay
      // behind the face-shot cameras
      const near = Math.abs(b.pos.x) < 2.2
      const z0 = -14
      const span = (near ? -1.5 : 1.5) - z0
      const z = z0 + ((((b.pos.z + travel.z - z0) % span) + span) % span)
      m.position.set(b.pos.x, b.pos.y + Math.sin(t * 0.35 + b.bob) * 0.25 + scroll.value * 2.5 * ((i % 3) - 1), z)
      m.rotation.set(b.rot.x + t * b.spin, b.rot.y, b.rot.z + t * b.spin * 0.6)
    })
  })
  return (
    <group ref={group}>
      {bars.map((b, i) => (
        <mesh key={i} material={mat}>
          <capsuleGeometry args={[0.045, b.len, 4, 10]} />
        </mesh>
      ))}
    </group>
  )
}

/** Fine dust floating in the studio light. */
export function Dust() {
  const ref = useRef<THREE.Points>(null)
  const N = 500
  const pos = useMemo(() => {
    const r = rand(29)
    const a = new Float32Array(N * 3)
    for (let i = 0; i < N; i++) a.set([(r() - 0.5) * 18, -5 + r() * 11, -10 + r() * 13], i * 3)
    return a
  }, [])
  const lastTravel = useRef(0)
  useFrame((_, dt) => {
    const g = ref.current?.geometry.attributes.position
    if (!g) return
    const a = g.array as Float32Array
    const dz = travel.z - lastTravel.current
    lastTravel.current = travel.z
    for (let i = 0; i < N; i++) {
      a[i * 3 + 1] += dt * 0.08
      if (a[i * 3 + 1] > 6) a[i * 3 + 1] -= 11
      // Drift past him with the floor as he walks, wrapping round
      a[i * 3 + 2] += dz
      if (a[i * 3 + 2] < -10) a[i * 3 + 2] += 13
      if (a[i * 3 + 2] > 3) a[i * 3 + 2] -= 13
    }
    g.needsUpdate = true
  })
  return (
    <points ref={ref} frustumCulled={false}>
      <bufferGeometry>
        <bufferAttribute attach="attributes-position" args={[pos, 3]} />
      </bufferGeometry>
      <pointsMaterial size={0.035} color={0xffd6d6} transparent opacity={0.55} depthWrite={false} sizeAttenuation />
    </points>
  )
}
