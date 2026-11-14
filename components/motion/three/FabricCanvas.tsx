'use client';

/**
 * Optional desktop hero effect: a softly waving piece of fabric (custom shader).
 * Loaded ONLY through components/motion/HeroFabric.tsx → desktopOnly(import()),
 * after idle. The hero poster image is the LCP element and the fallback; this
 * canvas fades in on top of it and pauses when off-screen or the tab is hidden.
 */
import { Canvas, useFrame } from '@react-three/fiber';
import { useEffect, useMemo, useRef, useState } from 'react';
import { Color, DoubleSide, type ShaderMaterial } from 'three';

const vertexShader = /* glsl */ `
  uniform float uTime;
  varying vec2 vUv;
  varying vec3 vPos;
  void main() {
    vUv = uv;
    vec3 p = position;
    float wave = sin(p.x * 1.6 + uTime * 0.9) * 0.18
               + sin(p.y * 2.3 + uTime * 0.7) * 0.10
               + sin((p.x + p.y) * 3.1 + uTime * 1.3) * 0.045;
    p.z += wave * (0.35 + uv.x * 0.9);
    vPos = p;
    gl_Position = projectionMatrix * modelViewMatrix * vec4(p, 1.0);
  }
`;

const fragmentShader = /* glsl */ `
  uniform vec3 uColor;
  uniform vec3 uShade;
  varying vec2 vUv;
  varying vec3 vPos;
  void main() {
    vec3 normal = normalize(cross(dFdx(vPos), dFdy(vPos)));
    float light = clamp(dot(normal, normalize(vec3(0.35, 0.5, 1.0))), 0.0, 1.0);
    // woven texture: warp + weft threads
    float warp = smoothstep(0.35, 0.65, abs(fract(vUv.x * 140.0) - 0.5) * 2.0);
    float weft = smoothstep(0.35, 0.65, abs(fract(vUv.y * 140.0) - 0.5) * 2.0);
    float weave = 0.92 + 0.08 * (warp * 0.5 + weft * 0.5);
    vec3 color = mix(uShade, uColor, 0.25 + light * 0.75) * weave;
    float edge = smoothstep(0.0, 0.08, vUv.x) * smoothstep(0.0, 0.08, vUv.y) * smoothstep(0.0, 0.08, 1.0 - vUv.y);
    gl_FragColor = vec4(color, edge);
  }
`;

function Cloth({ color, shade }: { color: string; shade: string }) {
  const material = useRef<ShaderMaterial>(null);
  const uniforms = useMemo(
    () => ({ uTime: { value: 0 }, uColor: { value: new Color(color) }, uShade: { value: new Color(shade) } }),
    [color, shade],
  );
  useFrame((_, delta) => {
    if (material.current) material.current.uniforms.uTime!.value += Math.min(delta, 0.05);
  });
  return (
    <mesh rotation={[-0.35, -0.45, 0.12]} position={[0.6, 0, 0]}>
      <planeGeometry args={[5.2, 3.6, 96, 64]} />
      <shaderMaterial
        ref={material}
        uniforms={uniforms}
        vertexShader={vertexShader}
        fragmentShader={fragmentShader}
        side={DoubleSide}
        transparent
      />
    </mesh>
  );
}

export default function FabricCanvas({
  color = '#e8522a',
  shade = '#5c1c0c',
  className,
}: {
  color?: string;
  shade?: string;
  className?: string;
}) {
  const wrapper = useRef<HTMLDivElement>(null);
  const [active, setActive] = useState(true);
  const [ready, setReady] = useState(false);

  useEffect(() => {
    const el = wrapper.current;
    if (!el) return;
    let visible = true;
    const update = () => setActive(visible && document.visibilityState === 'visible');
    const io = new IntersectionObserver(([entry]) => {
      visible = Boolean(entry?.isIntersecting);
      update();
    });
    io.observe(el);
    document.addEventListener('visibilitychange', update);
    return () => {
      io.disconnect();
      document.removeEventListener('visibilitychange', update);
    };
  }, []);

  return (
    <div
      ref={wrapper}
      aria-hidden="true"
      className={className}
      style={{ opacity: ready ? 1 : 0, transition: 'opacity 900ms ease' }}
    >
      <Canvas
        dpr={[1, 1.5]}
        frameloop={active ? 'always' : 'never'}
        camera={{ position: [0, 0, 4.2], fov: 42 }}
        gl={{ antialias: true, alpha: true, powerPreference: 'low-power' }}
        onCreated={() => setReady(true)}
      >
        <Cloth color={color} shade={shade} />
      </Canvas>
    </div>
  );
}
