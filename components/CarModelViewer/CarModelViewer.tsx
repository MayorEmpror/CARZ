"use client";

import { Suspense, useEffect, useMemo, useRef, useState } from "react";
import * as THREE from "three";
import { Canvas, useFrame } from "@react-three/fiber";
import {
  OrbitControls,
  Environment,
  Lightformer,
  Stage,
  useGLTF,
  MeshReflectorMaterial,
  Effects,
  Billboard,
} from "@react-three/drei";
import {
  Bloom,
  BrightnessContrast,
  DepthOfField,
  EffectComposer,
  N8AO,
  ToneMapping,
} from "@react-three/postprocessing";
import { ToneMappingMode } from "postprocessing";
import { useCarVisualizer } from "@/app/showroom/[id]/CarContext";
import { usePathname } from "next/navigation";
import type { IssueSeverity, SpecialistIssue } from "@/lib/specialist/analysis";

const TARGET_SIZE = 40;
const GROUND_EPSILON = TARGET_SIZE * 0.004;
const CAMERA_DISTANCE = 50;

/** Relative issue-marker size; small enough to stay subordinate to the wireframe. */
const MARKER_SCALE = 0.65;

// In renderer mode the car is scaled down relative to the viewer's
// TARGET_SIZE, so it sits comfortably inside frame at the fixed
// 50-unit camera distance instead of filling/overflowing the shot.
const RENDERER_SCALE_FACTOR = 0.72;

type Angle = "front" | "rear" | "left" | "right" | "three-quarter";

const ANGLE_DIRECTIONS: Record<Angle, [number, number, number]> = {
  front: [0, 1.05, 6],
  rear: [0, 1.05, -6],
  left: [-6, 1.05, 0],
  right: [6, 1.05, 0],
  "three-quarter": [4.5, 1.15, 5.2], // lower hero 3/4 automotive angle
};

function getCameraPosition(angle: Angle): [number, number, number] {
  const [x, y, z] = ANGLE_DIRECTIONS[angle];
  const length = Math.sqrt(x * x + y * y + z * z) || 1;
  const scale = CAMERA_DISTANCE / length;
  return [x * scale, y * scale, z * scale];
}

interface CarModelViewerProps {
  modelUrl?: string;
  ReflectorOn?: boolean;
  mode?: "viewer" | "renderer";
  angle?: Angle;
  onReady?: () => void;
  issues?: SpecialistIssue[];
  activeIssueId?: string | null;
  /** Enable studio post-processing (N8AO ambient occlusion + depth of field + ACES tone mapping). */
  postProcessing?: boolean;
  /** Toggle ambient occlusion when postProcessing is enabled (default true). */
  ao?: boolean;
  /** Toggle depth of field when postProcessing is enabled (default true). */
  dof?: boolean;
}

function CarModel({
  url,
  targetSize,
  onGroundLevel,
  issues,
  activeIssueId,
}: {
  url?: string;
  targetSize: number;
  onGroundLevel: (y: number) => void;
  issues: SpecialistIssue[];
  activeIssueId?: string | null;
}) {
  const { scene } = useGLTF(url ?? "");
  const visualState = useCarVisualizer()
  const pathname = usePathname()
  const normalized = useMemo(() => {
    if (!url) return null;
    const cloned = scene.clone(true);
    const box = new THREE.Box3().setFromObject(cloned);
    const size = new THREE.Vector3();
    box.getSize(size);
    const maxDim = Math.max(size.x, size.y, size.z) || 1;
    const scale = targetSize / maxDim;
    const center = new THREE.Vector3();
    box.getCenter(center);
    cloned.scale.setScalar(scale);
    cloned.position.set(
      -center.x * scale,
      -box.min.y * scale,
      -center.z * scale,
    );
    cloned.traverse(obj => {
      if (obj instanceof THREE.Mesh) {
        obj.castShadow = false
        obj.receiveShadow = false
        if (visualState) {
          if (visualState[0].mode === 'wireframe') {
            obj.material.wireframe = true
          }
        }
        
      }
    })
    return cloned;
  }, [scene, url, targetSize]);

  useEffect(() => {
    if (!normalized) return;
    const worldBox = new THREE.Box3().setFromObject(normalized);
    onGroundLevel(worldBox.min.y);
  }, [normalized, onGroundLevel]);

  const bounds = useMemo(
    () => (normalized ? new THREE.Box3().setFromObject(normalized) : null),
    [normalized],
  );
  if (!normalized) return null;
  return (
    <>
      <primitive object={normalized} />
      {issues.length > 0 && bounds && (
        <IssueMarkers issues={issues} bounds={bounds} activeIssueId={activeIssueId} />
      )}
    </>
  );
}

const SEVERITY_COLORS: Record<IssueSeverity, string> = {
  minor: "#facc15",
  moderate: "#fb923c",
  severe: "#ef4444",
};

/**
 * Marks found issues on the normalized car: a point and ring per issue,
 * with a line to a shared centre so the marks read as one inspection
 * rather than loose dots. Points scale in with a stagger; the lines are
 * drawn from the start.
 */
function IssueMarkers({
  issues,
  bounds,
  activeIssueId,
}: {
  issues: SpecialistIssue[];
  bounds: THREE.Box3;
  activeIssueId?: string | null;
}) {
  const points = useMemo(
    () =>
      issues.map(
        (issue) =>
          new THREE.Vector3(
            THREE.MathUtils.lerp(bounds.min.x, bounds.max.x, issue.position[0]),
            THREE.MathUtils.lerp(bounds.min.y, bounds.max.y, issue.position[1]),
            THREE.MathUtils.lerp(bounds.min.z, bounds.max.z, issue.position[2]),
          ),
      ),
    [issues, bounds],
  );

  const nodes = useRef<Array<THREE.Group | null>>([]);

  useFrame((state) => {
    const time = state.clock.elapsedTime;
    points.forEach((_, index) => {
      const node = nodes.current[index];
      const issue = issues[index];
      if (!node || !issue) return;
      const isSelected = activeIssueId != null && issue.id === activeIssueId;
      const local = Math.min(1, Math.max(0, (time - index * 0.14) / 0.65));
      const eased = 1 - Math.pow(1 - local, 3);
      const pulse = isSelected ? 1.25 + Math.sin(time * 5.2) * 0.18 : 1;
      node.scale.setScalar((0.25 + 0.75 * eased) * MARKER_SCALE * pulse);
    });
  });

  return (
    <group raycast={() => null} renderOrder={10}>
      {points.map((point, index) => {
        const issue = issues[index];
        const isPending = issue.status === "pending";
        const isSelected = activeIssueId != null && issue.id === activeIssueId;
        const baseColor = isPending ? "#38bdf8" : SEVERITY_COLORS[issue.severity];
        return (
          <Billboard key={issue.id} position={point}>
            <group
              ref={(node) => {
                nodes.current[index] = node;
              }}
            >
              <mesh renderOrder={10}>
                <sphereGeometry args={[isPending ? 0.8 : 1.1, 16, 16]} />
                <meshBasicMaterial
                  color={baseColor}
                  transparent={isPending}
                  opacity={isPending ? 0.65 : 1}
                  depthTest={false}
                  depthWrite={false}
                />
              </mesh>
              <mesh renderOrder={10}>
                <torusGeometry args={[2.1, isSelected ? 0.22 : 0.12, 8, 32]} />
                <meshBasicMaterial
                  color={isSelected ? "#ffffff" : baseColor}
                  transparent={isPending}
                  opacity={isPending ? 0.6 : 1}
                  depthTest={false}
                  depthWrite={false}
                />
              </mesh>
              {isSelected && (
                <mesh renderOrder={10}>
                  <torusGeometry args={[3.1, 0.12, 8, 32]} />
                  <meshBasicMaterial
                    color={baseColor}
                    transparent
                    opacity={0.7}
                    depthTest={false}
                    depthWrite={false}
                  />
                </mesh>
              )}
            </group>
          </Billboard>
        );
      })}
    </group>
  );
}

function easeInOutCubic(x: number): number {
  return x < 0.5 ? 4 * x * x * x : 1 - Math.pow(-2 * x + 2, 3) / 2;
}

function Loader() {
  const box = useRef<THREE.Mesh>(null)
  useFrame((state) => {
    if (box.current)
    {
      box.current.rotation.y = easeInOutCubic((state.clock.elapsedTime))
    }
  })
  
  return (
    <mesh ref={box}>
      <boxGeometry args={[1.0, 1.0, 1.0]} />
      <meshBasicMaterial color="#d4d4d8" wireframe />
    </mesh>
  );
}

const FOG_COLOR = "#0a0a0a";

function ReflectiveGround({ y, highQuality = false }: { y: number; highQuality?: boolean }) {
  return (
    <mesh rotation={[-Math.PI / 2, 0, 0]} position={[0, y, 0]} receiveShadow>
      <planeGeometry args={[100, 100]} />
      <MeshReflectorMaterial
        blur={highQuality ? [300, 80] : [400, 100]}
        resolution={highQuality ? 2048 : 1024}
        mixBlur={highQuality ? 0.85 : 1}
        mixStrength={highQuality ? 55 : 40}
        roughness={highQuality ? 0.85 : 1}
        depthScale={1.2}
        minDepthThreshold={0.4}
        maxDepthThreshold={1.4}
        color="#0a0a0a"
        metalness={highQuality ? 0.75 : 0.6}
        mirror={highQuality ? 0.65 : 0.5}
      />
    </mesh>
  );
}

// Original fixed lighting rig — used for both viewer and renderer modes,
// completely unchanged from the very first version.
function SceneLighting() {
  return (
    <>
      <ambientLight intensity={0.9} />
      <directionalLight
        position={[5, 8, 5]}
        intensity={1.2}
        castShadow
        shadow-mapSize-width={2048}
        shadow-mapSize-height={2048}
        shadow-camera-far={30}
        shadow-camera-left={-10}
        shadow-camera-right={10}
        shadow-camera-top={10}
        shadow-camera-bottom={-10}
      />
      <spotLight
        position={[-6, 5, -4]}
        angle={0.4}
        penumbra={0.6}
        intensity={0.5}
        color="#ffffff"
      />
    </>
  );
}

function StudioLighting() {
  return (
    <>
      <ambientLight intensity={0.45} />
      {/* Warm key light */}
      <directionalLight
        position={[18, 22, 16]}
        intensity={2.4}
        color="#fff6ea"
        castShadow
        shadow-mapSize-width={2048}
        shadow-mapSize-height={2048}
        shadow-camera-far={80}
        shadow-camera-left={-25}
        shadow-camera-right={25}
        shadow-camera-top={25}
        shadow-camera-bottom={-25}
      />
      {/* Cool rim light to separate dark wings/roofline from backdrop */}
      <directionalLight
        position={[-20, 14, -18]}
        intensity={1.6}
        color="#bcd7ff"
      />
      {/* Subtle low fill to bring out wheels and lower aero */}
      <spotLight
        position={[0, 6, 26]}
        angle={0.7}
        penumbra={0.9}
        intensity={1.2}
        color="#ffffff"
      />
      <hemisphereLight args={["#dfe8ff", "#1a1c22", 0.7]} />
    </>
  );
}

function StudioEnvironment() {
  return (
    <Environment resolution={512} frames={1} environmentIntensity={1.15}>
      {/* Overhead automotive softbox strip */}
      <Lightformer
        form="rect"
        intensity={4.5}
        color="#ffffff"
        position={[0, 14, 0]}
        rotation={[Math.PI / 2, 0, 0]}
        scale={[26, 5, 1]}
      />
      {/* Secondary parallel overhead strip for curved roof/hood highlights */}
      <Lightformer
        form="rect"
        intensity={2.6}
        color="#e6f0ff"
        position={[0, 12, 8]}
        rotation={[Math.PI / 2.2, 0, 0]}
        scale={[20, 2.5, 1]}
      />
      {/* Warm side kicker */}
      <Lightformer
        form="rect"
        intensity={2.2}
        color="#ffe8c8"
        position={[14, 4, 4]}
        rotation={[0, -Math.PI / 2, 0]}
        scale={[16, 4, 1]}
      />
      {/* Cool opposite kicker */}
      <Lightformer
        form="rect"
        intensity={2.0}
        color="#b8d4ff"
        position={[-14, 5, -2]}
        rotation={[0, Math.PI / 2, 0]}
        scale={[16, 4, 1]}
      />
      {/* Back rim panel so dark spoilers/mirrors stay crisp */}
      <Lightformer
        form="ring"
        intensity={1.8}
        color="#ffffff"
        position={[0, 6, -16]}
        scale={14}
      />
    </Environment>
  );
}

function StudioBackdrop() {
  return (
    <mesh position={[0, 8, -32]}>
      <planeGeometry args={[180, 90]} />
      <meshBasicMaterial color="#181c24" fog={false} />
    </mesh>
  );
}

function StudioPostProcessing({ ao, dof }: { ao: boolean; dof: boolean }) {
  // Camera sits at CAMERA_DISTANCE (50) looking at the origin (car center).
  // Keep focus tightly centered on the car while gently softening foreground/background.
  return (
    <EffectComposer multisampling={4}>
      {ao ? (
        <N8AO
          aoRadius={2.4}
          intensity={2.0}
          distanceFalloff={0.8}
          quality="high"
        />
      ) : (
        <></>
      )}
      {dof ? (
        <DepthOfField
          target={[0, 3, 0]}
          focalLength={0.03}
          bokehScale={1.5}
          height={720}
        />
      ) : (
        <></>
      )}
      <Bloom
        mipmapBlur
        luminanceThreshold={1.08}
        intensity={0.22}
      />
      <BrightnessContrast brightness={0.03} contrast={0.09} />
      <ToneMapping mode={ToneMappingMode.ACES_FILMIC} />
    </EffectComposer>
  );
}

export default function CarModelViewer({
  modelUrl = " ",
  ReflectorOn = true,
  mode = "viewer",
  angle = "three-quarter",
  onReady,
  issues,
  activeIssueId,
  postProcessing = false,
  ao = true,
  dof = true,
}: CarModelViewerProps) {
  const [groundY, setGroundY] = useState(-GROUND_EPSILON);
  const [modelLoaded, setModelLoaded] = useState(false);
  
  const targetSize =  
    mode === "renderer" ? TARGET_SIZE * RENDERER_SCALE_FACTOR : TARGET_SIZE;

  // Wait for real rendered frames (not just a fixed timer) before
  // signaling ready, so reflections/shadows/env map have actually
  // been drawn before Puppeteer screenshots the canvas.
  useEffect(() => {
    if (!modelLoaded || mode !== "renderer") return;

    let frames = 0;
    let raf: number;

    const tick = () => {
      frames++;
      if (frames > 30) {
        onReady?.();
      } else {
        raf = requestAnimationFrame(tick);
      }
    };
    raf = requestAnimationFrame(tick);

    return () => cancelAnimationFrame(raf);
  }, [modelLoaded, mode, onReady]);

  return (
    <div className="fixed inset-0 w-screen h-screen bg-linear-to-b from-[#0a0a0a] to-[#0a0a0a]">
      <Canvas
        id="car-canvas"
        shadows
        camera={{ position: getCameraPosition(angle), fov: mode === "renderer" ? 36 : 40 }}
        dpr={[1, 2]}
        gl={{
          preserveDrawingBuffer: true,
          toneMapping: THREE.ACESFilmicToneMapping,
          toneMappingExposure: mode === "renderer" ? 1.18 : 1.0,
        }}
        style={{ width: "100%", height: "100%", display: "block" }}
      >
        <color attach="background" args={[mode === "renderer" && postProcessing ? "#141820" : FOG_COLOR]} />
        <fog attach="fog" args={[mode === "renderer" && postProcessing ? "#141820" : FOG_COLOR, 38, 110]} />

        {mode === "renderer" && postProcessing ? <StudioLighting /> : <SceneLighting />}

        <Suspense fallback={<Loader />}>
          <Stage
            environment={mode === "renderer" && postProcessing ? undefined : "city"}
            intensity={mode === "renderer" && postProcessing ? 0.2 : 0.5}
            shadows={false}
            adjustCamera={false}
          >
            <CarModel
              url={modelUrl}
              targetSize={targetSize}
              issues={issues ?? []}
              activeIssueId={activeIssueId}
              onGroundLevel={(y) => {
                setGroundY(y - GROUND_EPSILON);
                setModelLoaded(true);
              }}
            />
          </Stage>

          {mode === "renderer" && postProcessing && <StudioBackdrop />}
          {ReflectorOn ? <ReflectiveGround y={groundY} highQuality={mode === "renderer" && postProcessing} /> : <></>}
          {mode === "renderer" && postProcessing ? (
            <StudioEnvironment />
          ) : (
            <Environment preset="city" />
          )}
        </Suspense>

        {postProcessing && (ao || dof) && (
          <StudioPostProcessing ao={ao} dof={dof} />
        )}

        {mode === "viewer" && (
          <OrbitControls
            maxDistance={50}
            minDistance={50}
            enablePan={false}
            minPolarAngle={Math.PI / 4}
            maxPolarAngle={Math.PI / 2.1}
            autoRotate
            autoRotateSpeed={0.8}
          />
        )}

      </Canvas>
    </div>
  );
}
