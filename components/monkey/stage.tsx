"use client"

import * as THREE from "three"
import { useEffect, useMemo, useRef, useState } from "react"
import { Canvas, useFrame, useThree } from "@react-three/fiber"
import { EffectComposer, Bloom } from "@react-three/postprocessing"
import Monkey, { FUR_LAYER } from "./monkey"
import { BackTitle, Backdrop, Dust, LightBars, StudioFloor } from "./studio"
import { Smoke } from "./smoke"
import { FLOOR, landing, PROFILE_SHIFT, profileFraming, sampleCamera, scroll, smooth, SMASH, walkFraming } from "./store"

const GLASS_Z = 1.8

function Rig() {
  const { camera, size } = useThree()
  useEffect(() => camera.layers.enable(FUR_LAYER), [camera])
  // scroll.value is moved on by the overlay's loop (tickScroll), which runs first each frame
  useFrame(() => {
    const { p, l } = sampleCamera(scroll.value)
    // Landing on a scene, the camera dips past it and floats back up, settling over a second
    const k = (performance.now() - landing.at) / 1000
    const dist = Math.hypot(p[0] - l[0], p[1] - l[1], p[2] - l[2])
    const bob = landing.at > 0 && k < 1.4 ? 0.012 * dist * landing.dir * Math.sin(k * Math.PI * 2) * Math.exp(-3.2 * k) : 0
    camera.position.set(p[0], p[1] - bob, p[2])
    camera.lookAt(l[0], l[1] - bob, l[2])

    // Slide the frame without changing the perspective: on landscape screens he walks right of
    // centre; on portrait ones the side profile is pulled in from the right edge
    const shift =
      size.width > size.height * 1.1
        ? 0.14 * walkFraming(scroll.value)
        : size.width < size.height * 0.85
          ? -PROFILE_SHIFT * profileFraming(scroll.value)
          : 0
    const cam = camera as THREE.PerspectiveCamera
    if (Math.abs(shift) > 0.001) cam.setViewOffset(size.width, size.height, -shift * size.width, 0, size.width, size.height)
    else if (cam.view?.enabled) cam.clearViewOffset()
  })
  return null
}

function Lights() {
  const rim = useRef<THREE.PointLight>(null)
  useFrame((state) => {
    if (rim.current) rim.current.intensity = 18 + Math.sin(state.clock.elapsedTime * 2) * 2
  })
  return (
    <>
      <hemisphereLight args={[0x2a2a30, 0x050505, 0.45]} />
      <directionalLight
        position={[-9.8, 12.6, 8.4]}
        intensity={2.2}
        color={0xffffff}
        castShadow
        shadow-mapSize={[2048, 2048]}
        shadow-bias={-0.0004}
        shadow-normalBias={0.02}
      />
      <directionalLight position={[3, 0.2, 3]} intensity={0.32} color={0xc9d2ff} />
      <directionalLight position={[-3.2, 1.2, -3]} intensity={1.3} color={0xffffff} />
      <directionalLight position={[3.4, 2, -2.8]} intensity={1.6} color={0xffffff} />
      <pointLight ref={rim} position={[-4, 2, -3]} color={0xb04aff} intensity={18} distance={16} decay={1.6} />
      <pointLight position={[3, 1, 4]} color={0xffa040} intensity={8} distance={10} decay={1.8} />
      {/* The warm light the two lit street lamps used to throw on him, kept without the lamps */}
      <pointLight position={[7, FLOOR + 5.6, -4]} color={0xffa23a} intensity={45} distance={16} decay={1.7} />
      <pointLight position={[-8, FLOOR + 5.6, -7]} color={0xffa23a} intensity={45} distance={16} decay={1.7} />
    </>
  )
}

function crackTexture() {
  const W = 1024
  const H = 640
  const c = document.createElement("canvas")
  c.width = W
  c.height = H
  const g = c.getContext("2d")!
  const cx = W / 2
  const cy = H * 0.55
  g.strokeStyle = "rgba(255,255,255,0.95)"
  g.lineCap = "round"
  const rays = 22
  for (let i = 0; i < rays; i++) {
    const a = (i / rays) * Math.PI * 2 + Math.random() * 0.15
    let x = cx
    let y = cy
    let ang = a
    const len = 260 + Math.random() * 460
    g.lineWidth = 2.2
    g.beginPath()
    g.moveTo(x, y)
    for (let d = 0; d < len; d += 28) {
      ang += (Math.random() - 0.5) * 0.28
      x += Math.cos(ang) * 28
      y += Math.sin(ang) * 28
      g.lineTo(x, y)
      if (Math.random() < 0.12) {
        g.save()
        g.lineWidth = 1
        g.moveTo(x, y)
        g.lineTo(x + Math.cos(ang + 0.9) * 60, y + Math.sin(ang + 0.9) * 60)
        g.restore()
        g.moveTo(x, y)
      }
    }
    g.stroke()
  }
  for (let r = 40; r < 340; r += 70) {
    g.lineWidth = 1.2
    g.beginPath()
    for (let i = 0; i <= 18; i++) {
      const a = (i / 18) * Math.PI * 2
      const rr = r + (Math.random() - 0.5) * 22
      const x = cx + Math.cos(a) * rr
      const y = cy + Math.sin(a) * rr * 0.8
      if (i === 0) g.moveTo(x, y)
      else g.lineTo(x, y)
    }
    g.stroke()
  }
  const t = new THREE.CanvasTexture(c)
  t.colorSpace = THREE.SRGBColorSpace
  return t
}

/** Invisible "screen" in front of the monkey that cracks when the guitar lands. */
function Glass() {
  const mat = useRef<THREE.MeshBasicMaterial>(null)
  const map = useMemo(() => crackTexture(), [])
  useFrame(() => {
    const t = scroll.value
    if (mat.current) mat.current.opacity = 0.95 * smooth(SMASH.crack[0], SMASH.crack[1], t) * (1 - smooth(0.985, 1.0, t) * 0.4)
  })
  return (
    <mesh position={[0, 0.8, GLASS_Z]}>
      <planeGeometry args={[7.4, 4.6]} />
      <meshBasicMaterial ref={mat} map={map} transparent opacity={0} depthWrite={false} toneMapped={false} />
    </mesh>
  )
}

/** Slower than this per frame (under 40 fps) at full sharpness, and the studio renders at 1x. */
const SLOW_FRAME_MS = 25

/**
 * Once he is built, gets the GPU ready for him behind the loading screen: compiles every material
 * in the scene (in parallel, where the browser can) and uploads every texture, then lets a couple
 * of frames render before saying the stage is ready. Without this, his first visible frame did
 * all of that at once and froze the page for a second or two as the loading screen faded,
 * worst on a first visit, before the browser has cached any compiled shaders.
 *
 * While still hidden it also times a few frames. If a dense screen can't hold 40 fps at full
 * sharpness, `onSlow` drops it to one pixel per CSS pixel before anyone sees it: the resolution
 * is chosen once, here, and never changes on screen (each change is a visible jump).
 */
function Warmup({ when, onDone, onSlow }: { when: boolean; onDone?: () => void; onSlow?: () => void }) {
  const { gl, scene, camera } = useThree()
  useEffect(() => {
    if (!when) return
    let live = true
    let raf = 0
    const finish = () => {
      if (!live) return
      live = false
      onDone?.()
    }
    // Never hold the loading screen up for good if a driver is slow to answer
    const cap = setTimeout(finish, 6000)
    const frames = (n: number, then: (ms: number[]) => void, ms: number[] = [], last = 0) => {
      if (!live) return
      raf = requestAnimationFrame((t) => {
        if (last) ms.push(t - last)
        if (n <= 1) then(ms)
        else frames(n - 1, then, ms, t)
      })
    }
    // A few real frames (shadow and bloom passes included), then time some at this sharpness
    const settle = () =>
      frames(3, () =>
        frames(9, (ms) => {
          const median = [...ms].sort((a, b) => a - b)[ms.length >> 1] ?? 0
          // A hidden tab throttles its frames, so it says nothing about the GPU
          if (gl.getPixelRatio() > 1 && median > SLOW_FRAME_MS && document.visibilityState === "visible") {
            onSlow?.()
            frames(3, finish)
          } else finish()
        })
      )
    // Hidden objects are skipped by the compiler: show everything for the moment it is called
    const hidden: THREE.Object3D[] = []
    scene.traverse((o) => {
      if (!o.visible) {
        hidden.push(o)
        o.visible = true
      }
    })
    let compiled: Promise<unknown> = Promise.resolve()
    try {
      compiled = gl.compileAsync(scene, camera)
      const seen = new Set<THREE.Texture>()
      scene.traverse((o) => {
        const mats = (o as THREE.Mesh).material
        for (const m of Array.isArray(mats) ? mats : mats ? [mats] : []) {
          for (const v of Object.values(m)) {
            if (v instanceof THREE.Texture && !seen.has(v)) {
              seen.add(v)
              gl.initTexture(v)
            }
          }
          const uniforms = (m as THREE.ShaderMaterial).uniforms
          if (uniforms) for (const u of Object.values(uniforms)) {
            if (u?.value instanceof THREE.Texture && !seen.has(u.value)) {
              seen.add(u.value)
              gl.initTexture(u.value)
            }
          }
        }
      })
    } catch {
      // Warming up is only an optimisation: on any error, carry on and let the first frames do it
    } finally {
      hidden.forEach((o) => (o.visible = false))
    }
    compiled.then(settle, settle)
    return () => {
      live = false
      clearTimeout(cap)
      cancelAnimationFrame(raf)
    }
  }, [when, gl, scene, camera, onDone, onSlow])
  return null
}

export default function Stage({ onReady, active = true }: { onReady?: () => void; active?: boolean }) {
  const [built, setBuilt] = useState(false)
  const onBuilt = useMemo(() => () => setBuilt(true), [])
  // Sharp on dense screens that can afford it, otherwise one pixel per CSS pixel (never less: his
  // fine hairs go soft and shimmer). Warmup decides, once, behind the loading screen.
  const [dpr, setDpr] = useState(() => Math.min(window.devicePixelRatio || 1, 1.75))
  const onSlow = useMemo(() => () => setDpr(1), [])
  return (
    <Canvas
      shadows
      frameloop={active ? "always" : "never"}
      dpr={dpr}
      camera={{ fov: 28, near: 0.1, far: 80, position: [2.09, 1.20, 1.35] }}
      gl={{ antialias: true, powerPreference: "high-performance" }}
    >
      <Rig />
      <Lights />
      {/* A red studio after the reference: backdrop, glossy floor, floating light bars, dust */}
      <Backdrop />
      <StudioFloor />
      <LightBars />
      <Dust />
      <BackTitle text="MUSE-ING" sub="LIVE MUSIC" />
      <Monkey onReady={onBuilt} />
      <Smoke />
      <Glass />
      <Warmup when={built} onDone={onReady} onSlow={onSlow} />
      <EffectComposer multisampling={4}>
        <Bloom intensity={0.85} luminanceThreshold={0.95} luminanceSmoothing={0.2} mipmapBlur />
      </EffectComposer>
    </Canvas>
  )
}
