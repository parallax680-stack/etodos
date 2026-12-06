import React, { useEffect, useRef, useState } from 'react';
import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import { ThemeMode } from '../types';
import { MascotMood, resolveMascotMood } from '../utils/mascotMood';
import {
  FocusEffectEvent,
  FocusEffectKind,
  getFocusEffectSpec,
  shouldTriggerCelebrationMood,
} from '../utils/focusEffects';

export interface FocusDesk3DProps {
  isRunning: boolean;
  isBreak: boolean;
  /** 0..1 progress ring around the 60-tick dial */
  progress: number;
  /** Live elapsed seconds (drives smooth mechanical sweep hand) */
  elapsedSeconds: number;
  /** 0..1 daily ToDo completion ratio (triggers owl celebration when it rises) */
  dailyCompletionRatio: number;
  /** External trigger counter to make the owl wave/cheer on demand */
  cheerTrigger?: number;
  /** Latest discrete interaction effect event (start, pause, lap, finish, owl_tap, clock_tap, etc.) */
  effectEvent?: FocusEffectEvent | null;
  theme: ThemeMode;
  fullViewport?: boolean;
  className?: string;
  onMoodChange?: (mood: MascotMood) => void;
  onOwlTap?: () => void;
  onClockTap?: () => void;
}

const _dummy = new THREE.Object3D();
const _color = new THREE.Color();
const _targetBg = new THREE.Color();
const _pointer = new THREE.Vector2();
const _raycaster = new THREE.Raycaster();

function detectSoftwareWebGL(): boolean {
  try {
    const gl = document.createElement('canvas').getContext('webgl2');
    if (!gl) return true;
    const ext = gl.getExtension('WEBGL_debug_renderer_info');
    const param = ext ? ext.UNMASKED_RENDERER_WEBGL : gl.RENDERER;
    const gpu = String(gl.getParameter(param));
    gl.getExtension('WEBGL_lose_context')?.loseContext();
    return /SwiftShader|llvmpipe|softpipe|Software|Basic Render/i.test(gpu);
  } catch {
    return true;
  }
}

function createDialFaceTexture(isDark: boolean): THREE.CanvasTexture {
  const size = 512;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d')!;
  const cx = size / 2;
  const cy = size / 2;

  // Warm archival paper dial (Light) or deep warm espresso dial (Dark)
  const grad = ctx.createRadialGradient(cx, cy, 12, cx, cy, size * 0.5);
  if (isDark) {
    grad.addColorStop(0, '#27211d');
    grad.addColorStop(1, '#1b1613');
  } else {
    grad.addColorStop(0, '#fffdf7');
    grad.addColorStop(1, '#f3ebdc');
  }
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, size, size);

  // Fine subtle stationery rings
  ctx.strokeStyle = isDark ? 'rgba(244,237,227,0.08)' : 'rgba(35,31,27,0.08)';
  ctx.lineWidth = 1.5;
  ctx.beginPath();
  ctx.arc(cx, cy, size * 0.365, 0, Math.PI * 2);
  ctx.stroke();

  ctx.beginPath();
  ctx.arc(cx, cy, size * 0.24, 0, Math.PI * 2);
  ctx.stroke();

  // 60 crisp minute ticks
  for (let i = 0; i < 60; i++) {
    const angle = (i / 60) * Math.PI * 2 - Math.PI / 2;
    const isMajor = i % 5 === 0;
    const isCardinal = i % 15 === 0;
    const rOuter = size * 0.43;
    const rInner = isCardinal ? size * 0.355 : isMajor ? size * 0.375 : size * 0.402;
    ctx.strokeStyle = isCardinal
      ? isDark
        ? '#e07a52'
        : '#b84a27'
      : isMajor
      ? isDark
        ? 'rgba(244,237,227,0.78)'
        : 'rgba(35,31,27,0.8)'
      : isDark
      ? 'rgba(166,155,141,0.36)'
      : 'rgba(108,99,88,0.36)';
    ctx.lineWidth = isCardinal ? 4.4 : isMajor ? 2.6 : 1.3;
    ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.moveTo(cx + Math.cos(angle) * rInner, cy + Math.sin(angle) * rInner);
    ctx.lineTo(cx + Math.cos(angle) * rOuter, cy + Math.sin(angle) * rOuter);
    ctx.stroke();
  }

  // Upright cardinal numerals (60, 15, 30, 45)
  ctx.fillStyle = isDark ? 'rgba(244,237,227,0.76)' : 'rgba(35,31,27,0.76)';
  ctx.font = '600 22px "IBM Plex Mono", monospace';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  const labels = [
    { txt: '60', a: -Math.PI / 2 },
    { txt: '15', a: 0 },
    { txt: '30', a: Math.PI / 2 },
    { txt: '45', a: Math.PI },
  ];
  for (const item of labels) {
    const r = size * 0.295;
    ctx.fillText(item.txt, cx + Math.cos(item.a) * r, cy + Math.sin(item.a) * r);
  }

  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.needsUpdate = true;
  return texture;
}

function createWalnutBumpTexture(): THREE.CanvasTexture {
  const size = 256;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d')!;
  ctx.fillStyle = '#808080';
  ctx.fillRect(0, 0, size, size);

  for (let y = 0; y < size; y++) {
    const grain =
      118 +
      Math.floor(
        ((Math.sin(y * 0.45) + Math.sin(y * 1.35) * 0.5 + Math.cos(y * 0.18) * 0.4 + 1.9) / 3.8) *
          26
      );
    ctx.fillStyle = `rgb(${grain},${grain},${grain})`;
    ctx.fillRect(0, y, size, 1);
  }

  const texture = new THREE.CanvasTexture(canvas);
  texture.wrapS = THREE.RepeatWrapping;
  texture.wrapT = THREE.RepeatWrapping;
  texture.repeat.set(2, 2);
  return texture;
}

function createContactShadowTexture(): THREE.CanvasTexture {
  const size = 256;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d')!;
  const grad = ctx.createRadialGradient(size / 2, size / 2, 12, size / 2, size / 2, size / 2);
  grad.addColorStop(0, 'rgba(35,24,14,0.42)');
  grad.addColorStop(0.55, 'rgba(35,24,14,0.16)');
  grad.addColorStop(1, 'rgba(35,24,14,0)');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, size, size);
  return new THREE.CanvasTexture(canvas);
}

export const FocusDesk3D: React.FC<FocusDesk3DProps> = ({
  isRunning,
  isBreak,
  progress,
  elapsedSeconds,
  dailyCompletionRatio,
  cheerTrigger = 0,
  effectEvent = null,
  theme,
  fullViewport = false,
  className = '',
  onMoodChange,
  onOwlTap,
  onClockTap,
}) => {
  const mountRef = useRef<HTMLDivElement>(null);
  const [webglUnavailable, setWebglUnavailable] = useState(false);
  const [currentMood, setCurrentMood] = useState<MascotMood>(() =>
    resolveMascotMood({ isRunning, isBreak, celebrationRemainingSec: 0 })
  );
  const [lastEffectKind, setLastEffectKind] = useState<string>('none');

  const propsRef = useRef({
    isRunning,
    isBreak,
    progress,
    elapsedSeconds,
    dailyCompletionRatio,
    theme,
    fullViewport,
    onMoodChange,
    onOwlTap,
    onClockTap,
  });
  propsRef.current = {
    isRunning,
    isBreak,
    progress,
    elapsedSeconds,
    dailyCompletionRatio,
    theme,
    fullViewport,
    onMoodChange,
    onOwlTap,
    onClockTap,
  };

  const triggerRenderRef = useRef<(() => void) | null>(null);
  const updateThemeRef = useRef<((mode: ThemeMode) => void) | null>(null);
  const triggerCheerRef = useRef<(() => void) | null>(null);
  const triggerEffectRef = useRef<((kind: FocusEffectKind) => void) | null>(null);
  const prevCompletionRef = useRef<number>(dailyCompletionRatio);
  const prevCheerRef = useRef<number>(cheerTrigger);
  const prevEffectIdRef = useRef<number>(effectEvent?.id ?? 0);

  // Trigger joyful owl hop & wing flap when daily completion rises or cheerTrigger increments
  useEffect(() => {
    if (dailyCompletionRatio > prevCompletionRef.current + 0.001) {
      triggerEffectRef.current?.('finish');
    }
    prevCompletionRef.current = dailyCompletionRatio;
  }, [dailyCompletionRatio]);

  useEffect(() => {
    if (cheerTrigger !== prevCheerRef.current) {
      prevCheerRef.current = cheerTrigger;
      triggerEffectRef.current?.('owl_tap');
    }
  }, [cheerTrigger]);

  useEffect(() => {
    if (effectEvent && effectEvent.id !== prevEffectIdRef.current) {
      prevEffectIdRef.current = effectEvent.id;
      triggerEffectRef.current?.(effectEvent.kind);
    }
  }, [effectEvent]);

  // Trigger on-demand render & theme update when props change without tearing down WebGL
  useEffect(() => {
    updateThemeRef.current?.(theme);
    triggerRenderRef.current?.();
  }, [isRunning, isBreak, progress, elapsedSeconds, dailyCompletionRatio, theme]);

  useEffect(() => {
    const container = mountRef.current;
    if (!container) return;

    const isSoftwareGl = detectSoftwareWebGL();
    const isMobileTouch =
      typeof window !== 'undefined' &&
      (window.innerWidth < 768 || window.matchMedia?.('(pointer: coarse)').matches);
    const reducedMotion =
      typeof window !== 'undefined' &&
      window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;

    let renderer: THREE.WebGLRenderer;
    try {
      renderer = new THREE.WebGLRenderer({
        antialias: !isSoftwareGl,
        powerPreference: isMobileTouch ? 'default' : 'high-performance',
      });
    } catch {
      setWebglUnavailable(true);
      return;
    }

    const width = Math.max(200, container.clientWidth);
    const height = Math.max(160, container.clientHeight);

    renderer.outputColorSpace = THREE.SRGBColorSpace;
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 1.1;
    renderer.setPixelRatio(
      isSoftwareGl ? 1 : Math.min(window.devicePixelRatio, isMobileTouch ? 1.5 : 2)
    );
    renderer.setSize(width, height);
    renderer.shadowMap.enabled = !isSoftwareGl;
    renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    renderer.domElement.style.display = 'block';
    renderer.domElement.style.width = '100%';
    renderer.domElement.style.height = '100%';
    container.appendChild(renderer.domElement);

    const scene = new THREE.Scene();
    const initialBgHex = propsRef.current.theme === 'dark' ? 0x191512 : 0xf6f1e7;
    scene.background = new THREE.Color(initialBgHex);
    scene.fog = new THREE.FogExp2(initialBgHex, 0.06);

    // Mandatory studio environment reflection on every device
    const pmremGenerator = new THREE.PMREMGenerator(renderer);
    const envTarget = pmremGenerator.fromScene(new RoomEnvironment(), 0.04);
    scene.environment = envTarget.texture;
    pmremGenerator.dispose();

    const camera = new THREE.PerspectiveCamera(34, width / height, 0.1, 45);
    camera.position.set(0.28, 3.05, 4.55);
    camera.lookAt(0.22, 0.34, 0.08);

    const controls = new OrbitControls(camera, renderer.domElement);
    controls.target.set(0.22, 0.34, 0.08);
    controls.enableDamping = !isSoftwareGl;
    controls.dampingFactor = 0.07;
    controls.enablePan = false;
    controls.enableRotate = propsRef.current.fullViewport || !isMobileTouch;
    controls.enableZoom = propsRef.current.fullViewport;
    controls.minDistance = 2.8;
    controls.maxDistance = 7.5;
    controls.minPolarAngle = 0.35;
    controls.maxPolarAngle = Math.PI * 0.45;
    controls.update();
    if (!propsRef.current.fullViewport && isMobileTouch) {
      renderer.domElement.style.touchAction = 'pan-y';
    }

    // Warm sunlight key + cool daylight hemi fill + warm parchment rim
    const hemiLight = new THREE.HemisphereLight(0xeef3fa, 0x3b2f24, 0.95);
    scene.add(hemiLight);

    const keyLight = new THREE.DirectionalLight(0xfff1dc, 2.05);
    keyLight.position.set(3.4, 5.4, 3.6);
    keyLight.castShadow = !isSoftwareGl;
    const shadowRes = isMobileTouch ? 512 : 1024;
    keyLight.shadow.mapSize.width = shadowRes;
    keyLight.shadow.mapSize.height = shadowRes;
    keyLight.shadow.camera.near = 0.5;
    keyLight.shadow.camera.far = 14;
    keyLight.shadow.camera.left = -3.4;
    keyLight.shadow.camera.right = 3.4;
    keyLight.shadow.camera.top = 3.4;
    keyLight.shadow.camera.bottom = -3.4;
    keyLight.shadow.bias = -0.0005;
    keyLight.shadow.normalBias = 0.02;
    scene.add(keyLight);

    const rimLight = new THREE.DirectionalLight(0xf3c99b, 0.72);
    rimLight.position.set(-3.4, 2.6, -2.8);
    scene.add(rimLight);

    // Procedural textures
    const walnutBump = createWalnutBumpTexture();
    const shadowTex = createContactShadowTexture();
    let dialTex = createDialFaceTexture(propsRef.current.theme === 'dark');
    dialTex.anisotropy = renderer.capabilities.getMaxAnisotropy();

    // Seamless shadow-catcher studio floor (exact match with Warm Paper / Warm Espresso card bg)
    const deskFloorMat = new THREE.ShadowMaterial({
      color: 0x1a120b,
      opacity: propsRef.current.theme === 'dark' ? 0.38 : 0.14,
    });
    const walnutBodyMat = new THREE.MeshStandardMaterial({
      color: propsRef.current.theme === 'dark' ? 0x432e21 : 0x563926,
      roughness: 0.56,
      metalness: 0.08,
      bumpMap: walnutBump,
      bumpScale: 0.009,
    });
    const brassMaterial = new THREE.MeshPhysicalMaterial({
      color: 0xd4b072,
      roughness: 0.22,
      metalness: 0.92,
      clearcoat: 0.45,
      clearcoatRoughness: 0.16,
    });
    const dialMaterial = new THREE.MeshStandardMaterial({
      color: 0xffffff,
      map: dialTex,
      roughness: 0.88,
      metalness: 0.02,
    });
    const batonMaterial = new THREE.MeshStandardMaterial({
      color: propsRef.current.theme === 'dark' ? 0xe5d7c3 : 0x3d332a,
      roughness: 0.28,
      metalness: 0.82,
    });
    const needleMaterial = new THREE.MeshStandardMaterial({
      color: 0xb84a27,
      emissive: 0x7c2d12,
      emissiveIntensity: 0.18,
      roughness: 0.32,
      metalness: 0.25,
    });
    const crownMaterial = new THREE.MeshStandardMaterial({
      color: 0xb84a27,
      roughness: 0.34,
      metalness: 0.45,
      bumpMap: walnutBump,
      bumpScale: 0.008,
    });

    // Owl mascot rich warm stoneware & chestnut wood materials (crisp contrast on both paper & espresso)
    const owlCeramicMat = new THREE.MeshStandardMaterial({
      color: propsRef.current.theme === 'dark' ? 0xa98d70 : 0xb99a78,
      roughness: 0.72,
      metalness: 0.04,
    });
    const owlBellyMat = new THREE.MeshStandardMaterial({
      color: propsRef.current.theme === 'dark' ? 0xeadcc7 : 0xf4e8d4,
      roughness: 0.88,
      metalness: 0.02,
    });
    const owlWingMat = new THREE.MeshStandardMaterial({
      color: propsRef.current.theme === 'dark' ? 0x734b32 : 0x845538,
      roughness: 0.64,
      metalness: 0.05,
    });
    const owlTuftMat = new THREE.MeshStandardMaterial({
      color: 0xa94222,
      roughness: 0.68,
      metalness: 0.04,
    });
    const owlEyeMat = new THREE.MeshPhysicalMaterial({
      color: 0x161210,
      roughness: 0.08,
      metalness: 0.12,
      clearcoat: 1.0,
      clearcoatRoughness: 0.05,
    });
    const owlGlintMat = new THREE.MeshBasicMaterial({ color: 0xfffdf8 });
    const owlBeakMat = new THREE.MeshStandardMaterial({
      color: 0xd98a2b,
      roughness: 0.42,
      metalness: 0.12,
    });
    const owlBlushMat = new THREE.MeshStandardMaterial({
      color: 0xd97b5b,
      emissive: 0xc24c28,
      emissiveIntensity: 0.0,
      roughness: 0.9,
      metalness: 0.0,
    });
    const bookCoverMat = new THREE.MeshStandardMaterial({
      color: 0xa94424,
      roughness: 0.76,
      metalness: 0.04,
    });
    const bookPagesMat = new THREE.MeshStandardMaterial({
      color: 0xf7efe0,
      roughness: 0.92,
      metalness: 0.0,
    });

    const geometries: THREE.BufferGeometry[] = [];
    const materials: THREE.Material[] = [
      deskFloorMat,
      walnutBodyMat,
      brassMaterial,
      dialMaterial,
      batonMaterial,
      needleMaterial,
      crownMaterial,
      owlCeramicMat,
      owlBellyMat,
      owlWingMat,
      owlTuftMat,
      owlEyeMat,
      owlGlintMat,
      owlBeakMat,
      owlBlushMat,
      bookCoverMat,
      bookPagesMat,
    ];
    const textures: THREE.Texture[] = [walnutBump, shadowTex];

    // Seamless warm paper/espresso studio floor plane
    const deskPadGeo = new THREE.PlaneGeometry(40, 40);
    geometries.push(deskPadGeo);
    const deskPad = new THREE.Mesh(deskPadGeo, deskFloorMat);
    deskPad.rotation.x = -Math.PI / 2;
    deskPad.position.set(0, 0, 0);
    deskPad.receiveShadow = !isSoftwareGl;
    scene.add(deskPad);

    // Contact shadows (grounded at y = 0.015)
    const chronoShadowGeo = new THREE.CircleGeometry(1.68, 32);
    const owlShadowGeo = new THREE.CircleGeometry(0.95, 28);
    geometries.push(chronoShadowGeo, owlShadowGeo);
    const shadowMat = new THREE.MeshBasicMaterial({
      map: shadowTex,
      transparent: true,
      depthWrite: false,
      opacity: 0.42,
    });
    materials.push(shadowMat);

    const chronoShadow = new THREE.Mesh(chronoShadowGeo, shadowMat);
    chronoShadow.rotation.x = -Math.PI / 2;
    chronoShadow.position.set(-0.56, 0.015, 0.02);
    scene.add(chronoShadow);

    const owlShadow = new THREE.Mesh(owlShadowGeo, shadowMat);
    owlShadow.rotation.x = -Math.PI / 2;
    owlShadow.position.set(1.26, 0.015, 0.08);
    scene.add(owlShadow);

    // =========================================================================
    // HERO 1: 9-PART PROCEDURAL WALNUT & BRASS DESK CHRONOMETER
    // =========================================================================
    const chronoGroup = new THREE.Group();
    chronoGroup.position.set(-0.56, 0, 0.02);
    scene.add(chronoGroup);

    // Grounded pedestal foot
    const footGeo = new THREE.CylinderGeometry(0.8, 0.92, 0.24, 48);
    geometries.push(footGeo);
    const footMesh = new THREE.Mesh(footGeo, walnutBodyMat);
    footMesh.position.y = 0.12;
    footMesh.castShadow = !isSoftwareGl;
    footMesh.receiveShadow = !isSoftwareGl;
    chronoGroup.add(footMesh);

    // Unified tilted chronometer body (zero dial clipping)
    const dialTiltGroup = new THREE.Group();
    dialTiltGroup.position.set(0, 0.24, 0);
    dialTiltGroup.rotation.x = 0.2;
    chronoGroup.add(dialTiltGroup);

    const housingPoints = [
      new THREE.Vector2(0.0, 0.0),
      new THREE.Vector2(1.04, 0.0),
      new THREE.Vector2(1.12, 0.07),
      new THREE.Vector2(1.12, 0.35),
      new THREE.Vector2(1.06, 0.43),
      new THREE.Vector2(0.95, 0.43),
      new THREE.Vector2(0.93, 0.35),
      new THREE.Vector2(0.0, 0.35),
    ];
    const housingGeo = new THREE.LatheGeometry(housingPoints, 48);
    geometries.push(housingGeo);
    const housingMesh = new THREE.Mesh(housingGeo, walnutBodyMat);
    housingMesh.castShadow = !isSoftwareGl;
    housingMesh.receiveShadow = !isSoftwareGl;
    dialTiltGroup.add(housingMesh);

    // Warm brushed brass bezel
    const bezelGeo = new THREE.TorusGeometry(0.99, 0.07, 18, 56);
    bezelGeo.rotateX(Math.PI / 2);
    geometries.push(bezelGeo);
    const bezelMesh = new THREE.Mesh(bezelGeo, brassMaterial);
    bezelMesh.position.y = 0.435;
    bezelMesh.castShadow = !isSoftwareGl;
    dialTiltGroup.add(bezelMesh);

    // Recessed warm paper dial (CircleGeometry keeps 60/15/30/45 upright)
    const dialGeo = new THREE.CircleGeometry(0.93, 48);
    geometries.push(dialGeo);
    const dialMesh = new THREE.Mesh(dialGeo, dialMaterial);
    dialMesh.rotation.x = -Math.PI / 2;
    dialMesh.position.y = 0.375;
    dialMesh.receiveShadow = !isSoftwareGl;
    dialTiltGroup.add(dialMesh);

    // 12 precision raised hour batons
    const batonGeo = new THREE.BoxGeometry(0.03, 0.02, 0.11);
    geometries.push(batonGeo);
    const batonInstanced = new THREE.InstancedMesh(batonGeo, batonMaterial, 12);
    for (let i = 0; i < 12; i++) {
      const a = (i / 12) * Math.PI * 2;
      _dummy.position.set(Math.sin(a) * 0.78, 0.39, -Math.cos(a) * 0.78);
      _dummy.rotation.set(0, -a, 0);
      _dummy.scale.set(i % 3 === 0 ? 1.3 : 1, 1, i % 3 === 0 ? 1.15 : 0.9);
      _dummy.updateMatrix();
      batonInstanced.setMatrixAt(i, _dummy.matrix);
    }
    batonInstanced.instanceMatrix.needsUpdate = true;
    batonInstanced.computeBoundingSphere();
    dialTiltGroup.add(batonInstanced);

    // 60 progress pips around inner chapter ring
    const pipGeo = new THREE.BoxGeometry(0.019, 0.015, 0.052);
    geometries.push(pipGeo);
    const pipMat = new THREE.MeshStandardMaterial({
      color: 0xffffff,
      roughness: 0.42,
      metalness: 0.2,
    });
    materials.push(pipMat);
    const pipInstanced = new THREE.InstancedMesh(pipGeo, pipMat, 60);
    for (let i = 0; i < 60; i++) {
      const a = (i / 60) * Math.PI * 2;
      _dummy.position.set(Math.sin(a) * 0.875, 0.39, -Math.cos(a) * 0.875);
      _dummy.rotation.set(0, -a, 0);
      _dummy.scale.set(1, 1, 1);
      _dummy.updateMatrix();
      pipInstanced.setMatrixAt(i, _dummy.matrix);
      _color.setHex(0xd4c8b6);
      pipInstanced.setColorAt(i, _color);
    }
    pipInstanced.instanceMatrix.needsUpdate = true;
    if (pipInstanced.instanceColor) pipInstanced.instanceColor.needsUpdate = true;
    pipInstanced.computeBoundingSphere();
    dialTiltGroup.add(pipInstanced);

    // Sculpted beveled sweep needle + brass center cap
    const handPivot = new THREE.Group();
    handPivot.position.y = 0.418;
    dialTiltGroup.add(handPivot);

    const needleShape = new THREE.Shape();
    needleShape.moveTo(-0.022, -0.17);
    needleShape.lineTo(0.022, -0.17);
    needleShape.lineTo(0.01, 0.65);
    needleShape.lineTo(0, 0.72);
    needleShape.lineTo(-0.01, 0.65);
    needleShape.closePath();

    const needleGeo = new THREE.ExtrudeGeometry(needleShape, {
      depth: 0.014,
      bevelEnabled: true,
      bevelThickness: 0.004,
      bevelSize: 0.004,
      bevelSegments: 2,
    });
    needleGeo.rotateX(-Math.PI / 2);
    geometries.push(needleGeo);
    const needleMesh = new THREE.Mesh(needleGeo, needleMaterial);
    needleMesh.castShadow = !isSoftwareGl;
    handPivot.add(needleMesh);

    const capGeo = new THREE.CylinderGeometry(0.072, 0.088, 0.044, 24);
    geometries.push(capGeo);
    const capMesh = new THREE.Mesh(capGeo, brassMaterial);
    capMesh.position.y = 0.012;
    handPivot.add(capMesh);

    // Top knurled terracotta crown + brass side pusher (pointing cleanly outward)
    const crownGroup = new THREE.Group();
    crownGroup.position.set(0, 0.24, -1.12);
    crownGroup.rotation.x = -Math.PI / 2;
    dialTiltGroup.add(crownGroup);

    const crownStemGeo = new THREE.CylinderGeometry(0.062, 0.062, 0.15, 20);
    const crownHeadGeo = new THREE.CylinderGeometry(0.14, 0.13, 0.11, 24);
    geometries.push(crownStemGeo, crownHeadGeo);
    const crownStem = new THREE.Mesh(crownStemGeo, brassMaterial);
    crownStem.position.y = 0.055;
    const crownHead = new THREE.Mesh(crownHeadGeo, crownMaterial);
    crownHead.position.y = 0.15;
    crownHead.castShadow = !isSoftwareGl;
    crownGroup.add(crownStem, crownHead);

    const pusherGeo = new THREE.CylinderGeometry(0.07, 0.08, 0.13, 20);
    geometries.push(pusherGeo);
    const sidePusher = new THREE.Mesh(pusherGeo, brassMaterial);
    sidePusher.position.set(0.83, 0.24, -0.83);
    sidePusher.rotation.set(-Math.PI / 2, 0, -Math.PI / 4);
    dialTiltGroup.add(sidePusher);

    // Expanding tactile pulse ring around the chronometer bezel
    const pulseRingGeo = new THREE.TorusGeometry(0.99, 0.028, 12, 48);
    pulseRingGeo.rotateX(Math.PI / 2);
    const pulseRingMat = new THREE.MeshBasicMaterial({
      color: 0xe07a52,
      transparent: true,
      opacity: 0,
      depthWrite: false,
    });
    geometries.push(pulseRingGeo);
    materials.push(pulseRingMat);
    const pulseRingMesh = new THREE.Mesh(pulseRingGeo, pulseRingMat);
    pulseRingMesh.position.y = 0.448;
    pulseRingMesh.visible = false;
    dialTiltGroup.add(pulseRingMesh);

    // Lightweight invisible hit proxy for clicking/tapping the 3D chronometer directly
    const chronoHitGeo = new THREE.CylinderGeometry(1.18, 1.18, 0.72, 16);
    const chronoHitMat = new THREE.MeshBasicMaterial({ visible: false });
    geometries.push(chronoHitGeo);
    materials.push(chronoHitMat);
    const chronoHitProxy = new THREE.Mesh(chronoHitGeo, chronoHitMat);
    chronoHitProxy.position.set(0, 0.45, 0);
    chronoGroup.add(chronoHitProxy);

    // =========================================================================
    // HERO 2: 12-PART ANIMATED 3D STUDY OWL MASCOT ("BİLGE BAYKUŞ")
    // =========================================================================
    const mascotAnchor = new THREE.Group();
    mascotAnchor.position.set(1.26, 0, 0.08);
    mascotAnchor.rotation.y = -0.26; // angled warmly toward the viewer & chronometer
    scene.add(mascotAnchor);

    // Grounded miniature hardcover study book pedestal (y = 0..0.19)
    const bookGroup = new THREE.Group();
    mascotAnchor.add(bookGroup);

    const bookCoverGeo = new THREE.BoxGeometry(1.06, 0.032, 0.84);
    const bookSpineGeo = new THREE.CylinderGeometry(0.095, 0.095, 0.84, 16, 1, false, 0, Math.PI);
    bookSpineGeo.rotateX(Math.PI / 2);
    bookSpineGeo.rotateZ(Math.PI / 2);
    const bookPagesGeo = new THREE.BoxGeometry(0.98, 0.135, 0.77);
    const ribbonGeo = new THREE.BoxGeometry(0.055, 0.012, 0.26);
    geometries.push(bookCoverGeo, bookSpineGeo, bookPagesGeo, ribbonGeo);

    const bookBottomCover = new THREE.Mesh(bookCoverGeo, bookCoverMat);
    bookBottomCover.position.set(0, 0.016, 0);
    bookBottomCover.receiveShadow = !isSoftwareGl;
    bookBottomCover.castShadow = !isSoftwareGl;

    const bookPages = new THREE.Mesh(bookPagesGeo, bookPagesMat);
    bookPages.position.set(0.02, 0.096, 0);
    bookPages.castShadow = !isSoftwareGl;

    const bookTopCover = new THREE.Mesh(bookCoverGeo, bookCoverMat);
    bookTopCover.position.set(0, 0.176, 0);
    bookTopCover.receiveShadow = !isSoftwareGl;
    bookTopCover.castShadow = !isSoftwareGl;

    const bookSpine = new THREE.Mesh(bookSpineGeo, bookCoverMat);
    bookSpine.position.set(-0.52, 0.096, 0);

    const ribbonMesh = new THREE.Mesh(ribbonGeo, brassMaterial);
    ribbonMesh.position.set(0.18, 0.1, 0.44);
    ribbonMesh.rotation.x = 0.28;

    bookGroup.add(bookBottomCover, bookPages, bookTopCover, bookSpine, ribbonMesh);

    // Animated owl root resting on top of the book (y = 0.192)
    const owlRoot = new THREE.Group();
    owlRoot.position.set(0, 0.192, 0);
    mascotAnchor.add(owlRoot);

    // Part 1: Plump sculpted stoneware ceramic owl body (LatheGeometry, bottom-center at y=0)
    const owlBodyPoints = [
      new THREE.Vector2(0.0, 0.0),
      new THREE.Vector2(0.28, 0.0),
      new THREE.Vector2(0.41, 0.1),
      new THREE.Vector2(0.47, 0.28),
      new THREE.Vector2(0.46, 0.48),
      new THREE.Vector2(0.39, 0.64),
      new THREE.Vector2(0.3, 0.72),
      new THREE.Vector2(0.0, 0.72),
    ];
    const owlBodyGeo = new THREE.LatheGeometry(owlBodyPoints, 36);
    geometries.push(owlBodyGeo);
    const owlBodyMesh = new THREE.Mesh(owlBodyGeo, owlCeramicMat);
    owlBodyMesh.castShadow = !isSoftwareGl;
    owlBodyMesh.receiveShadow = !isSoftwareGl;
    owlRoot.add(owlBodyMesh);

    // Part 2: Warm cream rounded belly patch
    const bellyGeo = new THREE.SphereGeometry(0.34, 24, 20);
    bellyGeo.scale(0.95, 1.02, 0.48);
    geometries.push(bellyGeo);
    const bellyMesh = new THREE.Mesh(bellyGeo, owlBellyMat);
    bellyMesh.position.set(0, 0.34, 0.32);
    owlRoot.add(bellyMesh);

    // Part 3: Tiny sculpted feet gripping the book cover
    const toeGeo = new THREE.CapsuleGeometry(0.032, 0.09, 6, 10);
    toeGeo.rotateX(Math.PI / 2);
    geometries.push(toeGeo);
    const footOffsets = [
      { x: -0.17, rotY: 0.18 },
      { x: -0.11, rotY: -0.05 },
      { x: 0.11, rotY: 0.05 },
      { x: 0.17, rotY: -0.18 },
    ];
    for (const f of footOffsets) {
      const toe = new THREE.Mesh(toeGeo, owlBeakMat);
      toe.position.set(f.x, 0.03, 0.27);
      toe.rotation.y = f.rotY;
      owlRoot.add(toe);
    }

    // Part 4 & 5: Articulated Left & Right Wings (pivoted at shoulders for lively flapping)
    const wingShape = new THREE.Shape();
    wingShape.moveTo(0, 0);
    wingShape.quadraticCurveTo(0.14, -0.08, 0.15, -0.28);
    wingShape.quadraticCurveTo(0.12, -0.46, 0.0, -0.5);
    wingShape.quadraticCurveTo(-0.08, -0.34, -0.05, -0.12);
    wingShape.closePath();

    const wingGeo = new THREE.ExtrudeGeometry(wingShape, {
      depth: 0.1,
      bevelEnabled: true,
      bevelThickness: 0.03,
      bevelSize: 0.025,
      bevelSegments: 3,
    });
    wingGeo.center();
    wingGeo.translate(0.02, -0.18, 0);
    geometries.push(wingGeo);

    const leftWingPivot = new THREE.Group();
    leftWingPivot.position.set(-0.42, 0.54, 0.02);
    const leftWingMesh = new THREE.Mesh(wingGeo, owlWingMat);
    leftWingMesh.scale.x = -1;
    leftWingMesh.rotation.y = 0.25;
    leftWingMesh.castShadow = !isSoftwareGl;
    leftWingPivot.add(leftWingMesh);
    owlRoot.add(leftWingPivot);

    const rightWingPivot = new THREE.Group();
    rightWingPivot.position.set(0.42, 0.54, 0.02);
    const rightWingMesh = new THREE.Mesh(wingGeo, owlWingMat);
    rightWingMesh.rotation.y = -0.25;
    rightWingMesh.castShadow = !isSoftwareGl;
    rightWingPivot.add(rightWingMesh);
    owlRoot.add(rightWingPivot);

    // Part 6: Articulated Head Group (curious tilts, nods, blinks!)
    const owlHeadPivot = new THREE.Group();
    owlHeadPivot.position.set(0, 0.68, 0.02);
    owlRoot.add(owlHeadPivot);

    const headGeo = new THREE.SphereGeometry(0.39, 32, 24);
    headGeo.scale(1.06, 0.88, 0.96);
    geometries.push(headGeo);
    const headMesh = new THREE.Mesh(headGeo, owlCeramicMat);
    headMesh.position.y = 0.22;
    headMesh.castShadow = !isSoftwareGl;
    headMesh.receiveShadow = !isSoftwareGl;
    owlHeadPivot.add(headMesh);

    // Part 7: Sculpted Terracotta Ear Tufts
    const tuftGeo = new THREE.ConeGeometry(0.105, 0.24, 16);
    geometries.push(tuftGeo);
    const leftTuft = new THREE.Mesh(tuftGeo, owlTuftMat);
    leftTuft.position.set(-0.26, 0.52, -0.02);
    leftTuft.rotation.set(-0.12, 0, 0.44);
    leftTuft.castShadow = !isSoftwareGl;

    const rightTuft = new THREE.Mesh(tuftGeo, owlTuftMat);
    rightTuft.position.set(0.26, 0.52, -0.02);
    rightTuft.rotation.set(-0.12, 0, -0.44);
    rightTuft.castShadow = !isSoftwareGl;
    owlHeadPivot.add(leftTuft, rightTuft);

    // Part 8: Cream Facial Eye Discs
    const faceDiscGeo = new THREE.CylinderGeometry(0.165, 0.165, 0.05, 24);
    faceDiscGeo.rotateX(Math.PI / 2);
    geometries.push(faceDiscGeo);
    const leftDisc = new THREE.Mesh(faceDiscGeo, owlBellyMat);
    leftDisc.position.set(-0.155, 0.24, 0.31);
    leftDisc.rotation.y = -0.18;
    const rightDisc = new THREE.Mesh(faceDiscGeo, owlBellyMat);
    rightDisc.position.set(0.155, 0.24, 0.31);
    rightDisc.rotation.y = 0.18;
    owlHeadPivot.add(leftDisc, rightDisc);

    // Part 9: Glossy Expressive Eyes + Catchlights + Animated Eyelids
    const eyeBallGeo = new THREE.SphereGeometry(0.088, 20, 16);
    const glintGeo = new THREE.SphereGeometry(0.022, 10, 10);
    const lidGeo = new THREE.SphereGeometry(0.096, 18, 12, 0, Math.PI * 2, 0, Math.PI * 0.52);
    geometries.push(eyeBallGeo, glintGeo, lidGeo);

    const leftEyeGroup = new THREE.Group();
    leftEyeGroup.position.set(-0.155, 0.245, 0.345);
    const leftEye = new THREE.Mesh(eyeBallGeo, owlEyeMat);
    const leftGlint = new THREE.Mesh(glintGeo, owlGlintMat);
    leftGlint.position.set(0.028, 0.03, 0.072);
    const leftLidPivot = new THREE.Group();
    const leftLid = new THREE.Mesh(lidGeo, owlCeramicMat);
    leftLidPivot.add(leftLid);
    leftEyeGroup.add(leftEye, leftGlint, leftLidPivot);

    const rightEyeGroup = new THREE.Group();
    rightEyeGroup.position.set(0.155, 0.245, 0.345);
    const rightEye = new THREE.Mesh(eyeBallGeo, owlEyeMat);
    const rightGlint = new THREE.Mesh(glintGeo, owlGlintMat);
    rightGlint.position.set(0.028, 0.03, 0.072);
    const rightLidPivot = new THREE.Group();
    const rightLid = new THREE.Mesh(lidGeo, owlCeramicMat);
    rightLidPivot.add(rightLid);
    rightEyeGroup.add(rightEye, rightGlint, rightLidPivot);

    owlHeadPivot.add(leftEyeGroup, rightEyeGroup);

    // Part 10: Warm Brushed Brass Study Spectacles
    const lensRingGeo = new THREE.TorusGeometry(0.135, 0.015, 12, 28);
    const bridgeGeo = new THREE.CylinderGeometry(0.012, 0.012, 0.07, 10);
    bridgeGeo.rotateZ(Math.PI / 2);
    geometries.push(lensRingGeo, bridgeGeo);

    const leftFrame = new THREE.Mesh(lensRingGeo, brassMaterial);
    leftFrame.position.set(-0.155, 0.245, 0.388);
    leftFrame.rotation.y = -0.12;
    const rightFrame = new THREE.Mesh(lensRingGeo, brassMaterial);
    rightFrame.position.set(0.155, 0.245, 0.388);
    rightFrame.rotation.y = 0.12;
    const bridge = new THREE.Mesh(bridgeGeo, brassMaterial);
    bridge.position.set(0, 0.26, 0.405);
    owlHeadPivot.add(leftFrame, rightFrame, bridge);

    // Part 11: Sculpted Golden-Amber Beak
    const beakGeo = new THREE.ConeGeometry(0.068, 0.145, 4);
    beakGeo.rotateX(Math.PI * 0.62);
    geometries.push(beakGeo);
    const beakMesh = new THREE.Mesh(beakGeo, owlBeakMat);
    beakMesh.position.set(0, 0.165, 0.415);
    owlHeadPivot.add(beakMesh);

    // Part 12: Soft Warm Terracotta Rosy Cheeks
    const cheekGeo = new THREE.CircleGeometry(0.048, 16);
    geometries.push(cheekGeo);
    const leftCheek = new THREE.Mesh(cheekGeo, owlBlushMat);
    leftCheek.position.set(-0.27, 0.13, 0.32);
    leftCheek.rotation.y = -0.42;
    const rightCheek = new THREE.Mesh(cheekGeo, owlBlushMat);
    rightCheek.position.set(0.27, 0.13, 0.32);
    rightCheek.rotation.y = 0.42;
    owlHeadPivot.add(leftCheek, rightCheek);

    // Lightweight invisible hit proxy for clicking/petting the owl mascot
    const owlHitGeo = new THREE.SphereGeometry(0.72, 10, 10);
    const owlHitMat = new THREE.MeshBasicMaterial({ visible: false });
    geometries.push(owlHitGeo);
    materials.push(owlHitMat);
    const owlHitProxy = new THREE.Mesh(owlHitGeo, owlHitMat);
    owlHitProxy.position.set(0, 0.72, 0);
    mascotAnchor.add(owlHitProxy);

    // =========================================================================
    // INSTANCED 3D SPARKLES / CELEBRATION STARS (ZERO GC IN RENDER LOOP)
    // =========================================================================
    const SPARKLE_MAX = 28;
    const sparkleGeo = new THREE.OctahedronGeometry(0.054, 0);
    const sparkleMat = new THREE.MeshStandardMaterial({
      color: 0xffffff,
      emissive: 0x6b4a1e,
      emissiveIntensity: 0.45,
      roughness: 0.28,
      metalness: 0.55,
    });
    geometries.push(sparkleGeo);
    materials.push(sparkleMat);
    const sparkleInstanced = new THREE.InstancedMesh(sparkleGeo, sparkleMat, SPARKLE_MAX);
    sparkleInstanced.frustumCulled = false;
    const sparklePalette = [0xe8b85a, 0xe07a52, 0x52b788, 0xfff3d6];
    const sparkleAge = new Float32Array(SPARKLE_MAX);
    const sparkleLife = new Float32Array(SPARKLE_MAX);
    const sparkleX = new Float32Array(SPARKLE_MAX);
    const sparkleY = new Float32Array(SPARKLE_MAX);
    const sparkleZ = new Float32Array(SPARKLE_MAX);
    const sparkleVx = new Float32Array(SPARKLE_MAX);
    const sparkleVy = new Float32Array(SPARKLE_MAX);
    const sparkleVz = new Float32Array(SPARKLE_MAX);
    const sparkleSpin = new Float32Array(SPARKLE_MAX);
    for (let i = 0; i < SPARKLE_MAX; i++) {
      sparkleLife[i] = 0;
      _dummy.position.set(0, -10, 0);
      _dummy.scale.set(0, 0, 0);
      _dummy.updateMatrix();
      sparkleInstanced.setMatrixAt(i, _dummy.matrix);
      _color.setHex(sparklePalette[i % sparklePalette.length]);
      sparkleInstanced.setColorAt(i, _color);
    }
    sparkleInstanced.instanceMatrix.needsUpdate = true;
    if (sparkleInstanced.instanceColor) sparkleInstanced.instanceColor.needsUpdate = true;
    scene.add(sparkleInstanced);

    // Theme updater without tearing down WebGL
    updateThemeRef.current = (mode: ThemeMode) => {
      const dark = mode === 'dark';
      const bgHex = dark ? 0x191512 : 0xf6f1e7;
      _targetBg.setHex(bgHex);
      if (scene.background instanceof THREE.Color) {
        scene.background.copy(_targetBg);
      }
      if (scene.fog instanceof THREE.FogExp2) {
        scene.fog.color.copy(_targetBg);
      }
      deskFloorMat.opacity = dark ? 0.38 : 0.14;
      walnutBodyMat.color.setHex(dark ? 0x432e21 : 0x563926);
      batonMaterial.color.setHex(dark ? 0xe5d7c3 : 0x3d332a);
      owlCeramicMat.color.setHex(dark ? 0xa98d70 : 0xb99a78);
      owlBellyMat.color.setHex(dark ? 0xeadcc7 : 0xf4e8d4);
      owlWingMat.color.setHex(dark ? 0x734b32 : 0x845538);

      const oldTex = dialTex;
      dialTex = createDialFaceTexture(dark);
      dialTex.anisotropy = renderer.capabilities.getMaxAnisotropy();
      dialMaterial.map = dialTex;
      dialMaterial.needsUpdate = true;
      oldTex.dispose();
    };

    if (!isSoftwareGl) {
      renderer.compile(scene, camera);
    }

    // Animation state (zero allocations inside render loop)
    let frameId = 0;
    let disposed = false;
    let renderBusy = false;
    let renderDirty = false;
    let lastTime = performance.now();
    let elapsedAnim = 0;
    let currentNeedleAngle = 0;
    let currentCrownDepress = 0;
    let celebrationRemaining = 0;
    let celebrationElapsed = 0;
    let activeEffectKind: FocusEffectKind | null = null;
    let activeEffectTime = 0;
    let activeEffectDuration = 0;
    let ringProgress = 1; // 0..1 active pulse, >=1 inactive
    let clockBounce = 0;
    let clockTilt = 0;
    let crownKick = 0;
    let pusherKick = 0;
    let needleGlowBoost = 0;
    let sparkleCursor = 0;
    let blinkTimer = 2.6;
    let blinkProgress = 0; // 0 = open, 1 = closed
    let reportedMood: MascotMood = resolveMascotMood({
      isRunning: propsRef.current.isRunning,
      isBreak: propsRef.current.isBreak,
      celebrationRemainingSec: 0,
    });

    function spawnSparkles(count: number, origin: 'clock' | 'owl' | 'both') {
      if (reducedMotion || count <= 0) return;
      for (let n = 0; n < count; n++) {
        const idx = sparkleCursor % SPARKLE_MAX;
        sparkleCursor++;
        const useOwl = origin === 'owl' || (origin === 'both' && n % 2 === 1);
        const ox = useOwl ? 1.26 : -0.56;
        const oy = useOwl ? 1.05 : 0.72;
        const oz = useOwl ? 0.14 : 0.08;
        const angle = ((n / Math.max(1, count)) * Math.PI * 2) + (n * 0.618);
        const radial = 0.25 + ((n * 37) % 10) * 0.065;
        sparkleX[idx] = ox + Math.cos(angle) * 0.16;
        sparkleY[idx] = oy + ((n % 3) * 0.05);
        sparkleZ[idx] = oz + Math.sin(angle) * 0.16;
        sparkleVx[idx] = Math.cos(angle) * radial * 1.15;
        sparkleVy[idx] = 1.45 + ((n * 29) % 10) * 0.12;
        sparkleVz[idx] = Math.sin(angle) * radial * 1.15;
        sparkleSpin[idx] = (n % 2 === 0 ? 1 : -1) * (4.2 + (n % 4) * 1.2);
        sparkleAge[idx] = 0;
        sparkleLife[idx] = 0.75 + ((n * 19) % 10) * 0.055;
      }
    }

    function syncVisualState(dt: number): boolean {
      const p = propsRef.current;
      let needsAnotherFrame = !isSoftwareGl && !reducedMotion;

      elapsedAnim += dt;

      // Advance discrete interaction effect timer
      if (activeEffectKind && activeEffectDuration > 0) {
        activeEffectTime += dt;
        if (activeEffectTime >= activeEffectDuration) {
          activeEffectKind = null;
          activeEffectTime = 0;
          activeEffectDuration = 0;
        } else {
          needsAnotherFrame = true;
        }
      }

      // Chronometer hand sweep
      const targetAngle = -(p.elapsedSeconds % 60) * ((Math.PI * 2) / 60);
      if (Math.abs(targetAngle - currentNeedleAngle) > Math.PI) {
        currentNeedleAngle = targetAngle;
      } else {
        const nextAngle = THREE.MathUtils.damp(currentNeedleAngle, targetAngle, 9, dt);
        if (Math.abs(nextAngle - targetAngle) > 0.002) needsAnotherFrame = true;
        currentNeedleAngle = nextAngle;
      }
      handPivot.rotation.y = currentNeedleAngle;

      // Warm Paper & Ink accents (terracotta focus vs botanical sage break)
      const isDark = p.theme === 'dark';
      const activeHex = p.isBreak
        ? isDark
          ? 0x52b788
          : 0x2d6a4f
        : isDark
        ? 0xe07a52
        : 0xb84a27;
      const activeEmissive = p.isBreak ? 0x1b4332 : 0x7c2d12;
      needleMaterial.color.setHex(activeHex);
      needleMaterial.emissive.setHex(activeEmissive);
      needleGlowBoost = THREE.MathUtils.damp(needleGlowBoost, 0, 5.5, dt);
      needleMaterial.emissiveIntensity = 0.18 + needleGlowBoost * 0.55;
      if (needleGlowBoost > 0.01) needsAnotherFrame = true;
      crownMaterial.color.setHex(activeHex);

      // Physical top crown depress + tactile kick & side pusher press
      const targetDepress = p.isRunning ? 0.04 : 0;
      const nextDepress = THREE.MathUtils.damp(currentCrownDepress, targetDepress, 10, dt);
      if (Math.abs(nextDepress - targetDepress) > 0.001) needsAnotherFrame = true;
      currentCrownDepress = nextDepress;

      crownKick = THREE.MathUtils.damp(crownKick, 0, 12, dt);
      pusherKick = THREE.MathUtils.damp(pusherKick, 0, 14, dt);
      clockBounce = THREE.MathUtils.damp(clockBounce, 0, 10, dt);
      clockTilt = THREE.MathUtils.damp(clockTilt, 0, 9, dt);
      if (
        Math.abs(crownKick) > 0.001 ||
        Math.abs(pusherKick) > 0.001 ||
        Math.abs(clockBounce) > 0.001 ||
        Math.abs(clockTilt) > 0.001
      ) {
        needsAnotherFrame = true;
      }

      crownGroup.position.z = -1.12 + currentCrownDepress + crownKick;
      sidePusher.position.set(0.83 - pusherKick * 0.72, 0.24, -0.83 + pusherKick * 0.72);
      chronoGroup.position.y = clockBounce;
      dialTiltGroup.rotation.x = 0.2 + clockTilt;

      // Expanding pulse ring around chronometer bezel
      if (ringProgress < 1 && !reducedMotion) {
        ringProgress = Math.min(1, ringProgress + dt * 1.45);
        const eased = 1 - Math.pow(1 - ringProgress, 3);
        const ringScale = 1.0 + eased * 0.52;
        pulseRingMesh.visible = ringProgress < 1;
        pulseRingMesh.scale.set(ringScale, 1, ringScale);
        pulseRingMesh.position.y = 0.448 + eased * 0.1;
        pulseRingMat.opacity = (1 - ringProgress) * 0.72;
        needsAnotherFrame = true;
      } else {
        pulseRingMesh.visible = false;
        pulseRingMat.opacity = 0;
      }

      // 3D Instanced sparkle particle physics
      let anySparkleAlive = false;
      for (let i = 0; i < SPARKLE_MAX; i++) {
        if (sparkleLife[i] > 0 && sparkleAge[i] < sparkleLife[i]) {
          sparkleAge[i] += dt;
          const t = sparkleAge[i] / sparkleLife[i];
          if (t >= 1) {
            sparkleLife[i] = 0;
            _dummy.position.set(0, -10, 0);
            _dummy.scale.set(0, 0, 0);
            _dummy.updateMatrix();
            sparkleInstanced.setMatrixAt(i, _dummy.matrix);
          } else {
            anySparkleAlive = true;
            sparkleX[i] += sparkleVx[i] * dt;
            sparkleY[i] += sparkleVy[i] * dt;
            sparkleZ[i] += sparkleVz[i] * dt;
            sparkleVy[i] -= 2.95 * dt; // soft studio gravity
            const s = Math.sin(t * Math.PI) * 1.15;
            _dummy.position.set(sparkleX[i], sparkleY[i], sparkleZ[i]);
            _dummy.rotation.set(
              sparkleAge[i] * sparkleSpin[i],
              sparkleAge[i] * sparkleSpin[i] * 0.8,
              0
            );
            _dummy.scale.set(s, s, s);
            _dummy.updateMatrix();
            sparkleInstanced.setMatrixAt(i, _dummy.matrix);
          }
        }
      }
      if (anySparkleAlive) {
        sparkleInstanced.instanceMatrix.needsUpdate = true;
        needsAnotherFrame = true;
      } else if (sparkleCursor > 0) {
        sparkleInstanced.instanceMatrix.needsUpdate = true;
      }

      // 60 chapter progress pips
      const filledCount = Math.round(THREE.MathUtils.clamp(p.progress, 0, 1) * 60);
      const inactivePipHex = isDark ? 0x3b332c : 0xd5c8b5;
      for (let i = 0; i < 60; i++) {
        _color.setHex(i < filledCount ? activeHex : inactivePipHex);
        pipInstanced.setColorAt(i, _color);
      }
      if (pipInstanced.instanceColor) pipInstanced.instanceColor.needsUpdate = true;

      // Mascot celebration countdown
      if (celebrationRemaining > 0) {
        celebrationRemaining = Math.max(0, celebrationRemaining - dt);
        celebrationElapsed += dt;
        if (celebrationRemaining > 0) needsAnotherFrame = true;
      } else {
        celebrationElapsed = 0;
      }

      const mood = resolveMascotMood({
        isRunning: p.isRunning,
        isBreak: p.isBreak,
        celebrationRemainingSec: celebrationRemaining,
      });
      if (mood !== reportedMood) {
        reportedMood = mood;
        setCurrentMood(mood);
        p.onMoodChange?.(mood);
      }

      // Natural blinking cadence
      blinkTimer -= dt;
      if (blinkTimer <= 0) {
        blinkTimer = 3.2 + (Math.sin(elapsedAnim * 1.9) + 1) * 1.1;
      }
      const isBlinking = blinkTimer < 0.16;
      const targetBlink =
        mood === 'resting' ? 0.56 : isBlinking ? 1.0 : 0.0;
      blinkProgress = THREE.MathUtils.damp(blinkProgress, targetBlink, 24, dt);

      // Eyelid rotation (-1.52 rad = tucked cleanly behind socket for wide-open bright eyes, +0.22 rad = closed blink)
      const lidRotX = THREE.MathUtils.lerp(-1.52, 0.22, blinkProgress);
      leftLidPivot.rotation.x = lidRotX;
      rightLidPivot.rotation.x = lidRotX;

      // Owl body & head & wing charming procedural choreography
      let targetHopY = 0;
      let targetScaleY = 1;
      let targetHeadRotZ = 0;
      let targetHeadRotY = 0;
      let targetHeadRotX = 0;
      let targetWingFlap = 0.06;
      let targetBeakScale = 1;
      let targetBlushGlow = 0;
      let targetTuftPerk = 0;

      const effectSpec = activeEffectKind ? getFocusEffectSpec(activeEffectKind) : null;
      const effectProgress =
        effectSpec && activeEffectDuration > 0
          ? Math.min(1, activeEffectTime / activeEffectDuration)
          : 0;
      const effectEnv = Math.sin(effectProgress * Math.PI);

      if (!reducedMotion) {
        if (effectSpec && effectSpec.owlAction === 'hoot') {
          // Joyful hooting hop + beak chirp bob + bright cheeks + tufted perk!
          const hopWave = Math.abs(Math.sin(activeEffectTime * Math.PI * 2.8));
          targetHopY = hopWave * 0.24 * effectEnv;
          targetScaleY = 1 + hopWave * 0.065 * effectEnv;
          targetWingFlap = 0.28 + Math.abs(Math.sin(activeEffectTime * Math.PI * 5.6)) * 0.72 * effectEnv;
          targetHeadRotZ = Math.sin(activeEffectTime * Math.PI * 3.6) * 0.2 * effectEnv;
          targetHeadRotY = Math.sin(activeEffectTime * Math.PI * 2.2) * 0.18 * effectEnv;
          targetHeadRotX = -0.1 * effectEnv;
          targetBeakScale = 1 + Math.abs(Math.sin(activeEffectTime * Math.PI * 6.0)) * 0.26 * effectEnv;
          targetBlushGlow = 0.55 * effectEnv;
          targetTuftPerk = 0.18 * effectEnv;
        } else if (mood === 'celebrating' || (effectSpec && effectSpec.owlAction === 'celebrate')) {
          // Two cheerful springy hops + enthusiastic wing flaps + happy head wiggle!
          const tRef = celebrationElapsed > 0 ? celebrationElapsed : activeEffectTime;
          const hopWave = Math.abs(Math.sin(tRef * Math.PI * 2.6));
          targetHopY = hopWave * 0.24;
          targetScaleY = 1 + hopWave * 0.06 - (1 - hopWave) * 0.03;
          targetWingFlap = 0.25 + Math.abs(Math.sin(tRef * Math.PI * 5.2)) * 0.76;
          targetHeadRotZ = Math.sin(tRef * Math.PI * 4.0) * 0.19;
          targetHeadRotY = Math.sin(tRef * Math.PI * 2.0) * 0.16;
          targetHeadRotX = -0.09;
          targetBlushGlow = 0.45;
          targetTuftPerk = 0.15;
        } else if (effectSpec && effectSpec.owlAction === 'nod') {
          // Confident encouraging double-nod toward the chronometer + crisp wing perk
          const nodWave = Math.sin(activeEffectTime * Math.PI * 4.2);
          targetHopY = Math.max(0, nodWave) * 0.07 * effectEnv;
          targetScaleY = 1 + 0.04 * effectEnv;
          targetHeadRotX = 0.12 + nodWave * 0.16 * effectEnv;
          targetHeadRotY = -0.22 * effectEnv;
          targetWingFlap = 0.18 + 0.34 * effectEnv;
          targetTuftPerk = 0.12 * effectEnv;
        } else if (effectSpec && effectSpec.owlAction === 'curious') {
          // Adorable curious head tilt on pause/reset
          targetHeadRotZ = 0.25 * effectEnv;
          targetHeadRotY = -0.18 * effectEnv;
          targetHeadRotX = -0.04 * effectEnv;
          targetWingFlap = 0.08;
        } else if (mood === 'focused') {
          // Steady calm breathing + slight attentive forward lean + subtle encouraging nod
          const breath = Math.sin(elapsedAnim * 2.2);
          targetScaleY = 1 + breath * 0.018;
          targetHeadRotX = 0.08 + Math.sin(elapsedAnim * 1.1) * 0.035;
          targetHeadRotY = -0.14 + Math.sin(elapsedAnim * 0.65) * 0.08; // peeks thoughtfully toward chronometer
          targetHeadRotZ = Math.sin(elapsedAnim * 0.9) * 0.04;
          targetWingFlap = 0.04 + (breath + 1) * 0.025;
        } else if (mood === 'resting') {
          // Cozy relaxed sway during Pomodoro break
          const sway = Math.sin(elapsedAnim * 1.15);
          targetScaleY = 1 + Math.sin(elapsedAnim * 1.4) * 0.022;
          targetHeadRotZ = sway * 0.14;
          targetHeadRotX = 0.12;
          targetWingFlap = 0.02;
        } else {
          // Idle: gentle breathing + curious head tilts looking at user & clock
          const breath = Math.sin(elapsedAnim * 1.8);
          targetScaleY = 1 + breath * 0.016;
          targetHeadRotZ = Math.sin(elapsedAnim * 0.85) * 0.11;
          targetHeadRotY = Math.sin(elapsedAnim * 0.52) * 0.22;
          targetHeadRotX = Math.sin(elapsedAnim * 0.7) * 0.03;
          targetWingFlap = 0.05 + (breath + 1) * 0.035;
        }
      }

      owlRoot.position.y = THREE.MathUtils.damp(owlRoot.position.y, 0.192 + targetHopY, 12, dt);
      owlRoot.scale.y = THREE.MathUtils.damp(owlRoot.scale.y, targetScaleY, 10, dt);
      owlRoot.scale.x = 1 / Math.sqrt(owlRoot.scale.y);
      owlRoot.scale.z = owlRoot.scale.x;

      owlHeadPivot.rotation.z = THREE.MathUtils.damp(owlHeadPivot.rotation.z, targetHeadRotZ, 8, dt);
      owlHeadPivot.rotation.y = THREE.MathUtils.damp(owlHeadPivot.rotation.y, targetHeadRotY, 7, dt);
      owlHeadPivot.rotation.x = THREE.MathUtils.damp(owlHeadPivot.rotation.x, targetHeadRotX, 8, dt);

      leftWingPivot.rotation.z = THREE.MathUtils.damp(leftWingPivot.rotation.z, -targetWingFlap, 14, dt);
      rightWingPivot.rotation.z = THREE.MathUtils.damp(rightWingPivot.rotation.z, targetWingFlap, 14, dt);

      const nextBeakScale = THREE.MathUtils.damp(beakMesh.scale.y, targetBeakScale, 16, dt);
      beakMesh.scale.set(1, nextBeakScale, 1);
      owlBlushMat.emissiveIntensity = THREE.MathUtils.damp(
        owlBlushMat.emissiveIntensity,
        targetBlushGlow,
        10,
        dt
      );
      leftTuft.rotation.z = THREE.MathUtils.damp(leftTuft.rotation.z, 0.44 - targetTuftPerk, 12, dt);
      rightTuft.rotation.z = THREE.MathUtils.damp(rightTuft.rotation.z, -0.44 + targetTuftPerk, 12, dt);

      // Gentle chronometer breathing poise while running
      if (p.isRunning && !reducedMotion) {
        chronoGroup.rotation.y = Math.sin(elapsedAnim * 1.0) * 0.03;
        needsAnotherFrame = true;
      } else {
        const nextRot = THREE.MathUtils.damp(chronoGroup.rotation.y, 0, 6, dt);
        if (Math.abs(nextRot) > 0.001) needsAnotherFrame = true;
        chronoGroup.rotation.y = nextRot;
      }

      return needsAnotherFrame;
    }

    function afterDraw(cb: () => void) {
      if (disposed) return;
      const gl = renderer.getContext() as WebGL2RenderingContext;
      if (typeof gl.fenceSync === 'function') {
        const sync = gl.fenceSync(gl.SYNC_GPU_COMMANDS_COMPLETE, 0);
        gl.flush();
        const poll = () => {
          if (disposed) {
            if (sync) gl.deleteSync(sync);
            return;
          }
          const state = sync && gl.getSyncParameter(sync, gl.SYNC_STATUS);
          if (state === gl.UNSIGNALED) {
            frameId = window.setTimeout(poll, 5);
          } else {
            if (sync) gl.deleteSync(sync);
            frameId = window.setTimeout(cb, 80);
          }
        };
        frameId = window.setTimeout(poll, 5);
      } else {
        frameId = window.setTimeout(cb, 80);
      }
    }

    function requestRender() {
      if (disposed) return;
      if (renderBusy) {
        renderDirty = true;
        return;
      }
      renderBusy = true;
      frameId = requestAnimationFrame(() => {
        if (disposed) return;
        renderDirty = false;
        const now = performance.now();
        const dt = Math.min(0.05, Math.max(0.001, (now - lastTime) / 1000));
        lastTime = now;

        const controlsChanged = controls.update();
        const animActive = syncVisualState(dt);
        renderer.render(scene, camera);

        const done = () => {
          renderBusy = false;
          if (!disposed && (renderDirty || animActive || (controlsChanged && !isSoftwareGl))) {
            requestRender();
          }
        };

        if (isSoftwareGl) afterDraw(done);
        else done();
      });
    }

    function triggerEffect(kind: FocusEffectKind) {
      const spec = getFocusEffectSpec(kind);
      activeEffectKind = kind;
      activeEffectTime = 0;
      activeEffectDuration = spec.durationSec;
      setLastEffectKind(kind);

      if (shouldTriggerCelebrationMood(kind)) {
        celebrationRemaining = Math.max(celebrationRemaining, spec.durationSec);
        celebrationElapsed = 0;
      }
      if (spec.clockBounceY !== 0) clockBounce = spec.clockBounceY;
      if (spec.clockTiltX !== 0) clockTilt = spec.clockTiltX;
      if (spec.crownPunch !== 0) crownKick = spec.crownPunch;
      if (spec.pusherPunch !== 0) pusherKick = spec.pusherPunch;
      if (spec.ringPulse) {
        pulseRingMat.color.setHex(spec.ringColorHex);
        ringProgress = 0;
        needleGlowBoost = 1;
      }
      if (spec.sparkleCount > 0) {
        spawnSparkles(spec.sparkleCount, spec.sparkleOrigin);
      }
      requestRender();
    }

    triggerRenderRef.current = requestRender;
    triggerEffectRef.current = triggerEffect;
    triggerCheerRef.current = () => triggerEffect('owl_tap');

    // Interactive raycasting on BOTH the 3D Study Owl mascot and the 3D Walnut Chronometer
    const interactiveProxies = [owlHitProxy, chronoHitProxy];
    let pointerDownPos = { x: 0, y: 0 };
    let lastHoverCheck = 0;

    const handlePointerDown = (e: PointerEvent) => {
      pointerDownPos = { x: e.clientX, y: e.clientY };
    };
    const handlePointerMove = (e: PointerEvent) => {
      if (isMobileTouch) return;
      const now = performance.now();
      if (now - lastHoverCheck < 60) return;
      lastHoverCheck = now;
      const rect = renderer.domElement.getBoundingClientRect();
      _pointer.x = ((e.clientX - rect.left) / rect.width) * 2 - 1;
      _pointer.y = -((e.clientY - rect.top) / rect.height) * 2 + 1;
      _raycaster.setFromCamera(_pointer, camera);
      const hits = _raycaster.intersectObjects(interactiveProxies, false);
      renderer.domElement.style.cursor = hits.length > 0 ? 'pointer' : 'grab';
    };
    const handlePointerUp = (e: PointerEvent) => {
      const dist = Math.hypot(e.clientX - pointerDownPos.x, e.clientY - pointerDownPos.y);
      if (dist > 6) return; // drag orbit, not tap
      const rect = renderer.domElement.getBoundingClientRect();
      _pointer.x = ((e.clientX - rect.left) / rect.width) * 2 - 1;
      _pointer.y = -((e.clientY - rect.top) / rect.height) * 2 + 1;
      _raycaster.setFromCamera(_pointer, camera);
      const hits = _raycaster.intersectObjects(interactiveProxies, false);
      if (hits.length > 0) {
        if (hits[0].object === owlHitProxy) {
          triggerEffect('owl_tap');
          propsRef.current.onOwlTap?.();
        } else if (hits[0].object === chronoHitProxy) {
          triggerEffect('clock_tap');
          propsRef.current.onClockTap?.();
        }
      }
    };
    renderer.domElement.addEventListener('pointerdown', handlePointerDown);
    renderer.domElement.addEventListener('pointermove', handlePointerMove);
    renderer.domElement.addEventListener('pointerup', handlePointerUp);

    const handleControlsChange = () => requestRender();
    controls.addEventListener('change', handleControlsChange);

    const ro = new ResizeObserver((entries) => {
      const entry = entries[0];
      if (!entry || disposed) return;
      const w = Math.max(200, Math.floor(entry.contentRect.width));
      const h = Math.max(160, Math.floor(entry.contentRect.height));
      camera.aspect = w / h;
      camera.updateProjectionMatrix();
      renderer.setSize(w, h);
      renderer.render(scene, camera);
      requestRender();
    });
    ro.observe(container);

    const handleContextLost = (e: Event) => {
      e.preventDefault();
      cancelAnimationFrame(frameId);
      clearTimeout(frameId);
    };
    const handleContextRestored = () => {
      requestRender();
    };
    renderer.domElement.addEventListener('webglcontextlost', handleContextLost);
    renderer.domElement.addEventListener('webglcontextrestored', handleContextRestored);

    // Initial render
    syncVisualState(0.016);
    renderer.render(scene, camera);
    requestRender();

    return () => {
      disposed = true;
      triggerRenderRef.current = null;
      updateThemeRef.current = null;
      triggerCheerRef.current = null;
      triggerEffectRef.current = null;
      cancelAnimationFrame(frameId);
      clearTimeout(frameId);
      ro.disconnect();
      controls.removeEventListener('change', handleControlsChange);
      controls.dispose();
      renderer.domElement.removeEventListener('pointerdown', handlePointerDown);
      renderer.domElement.removeEventListener('pointermove', handlePointerMove);
      renderer.domElement.removeEventListener('pointerup', handlePointerUp);
      renderer.domElement.removeEventListener('webglcontextlost', handleContextLost);
      renderer.domElement.removeEventListener('webglcontextrestored', handleContextRestored);

      geometries.forEach((g) => g.dispose());
      materials.forEach((m) => m.dispose());
      textures.forEach((t) => t.dispose());
      dialTex.dispose();
      envTarget.dispose();
      renderer.dispose();
      if (renderer.domElement.parentNode === container) {
        container.removeChild(renderer.domElement);
      }
    };
  }, []);

  if (webglUnavailable) {
    return (
      <div
        className={`flex items-center justify-center rounded-xl border border-[#e4dac8] bg-[#f6f1e7] text-xs text-[#6c6358] dark:border-[#302923] dark:bg-[#1a1613] dark:text-[#a69b8d] ${className}`}
      >
        3D Odak Kronometresi ve Bilge Baykuş
      </div>
    );
  }

  return (
    <div
      ref={mountRef}
      data-testid="focus-desk-3d-canvas"
      data-running={isRunning ? 'true' : 'false'}
      data-mascot-mood={currentMood}
      data-last-effect={lastEffectKind}
      data-theme={theme}
      aria-label="İnteraktif 3D odak kronometresi ve Bilge Baykuş maskotu — döndürmek için sürükle, saate veya baykuşa tıklayarak etkileşime geç"
      className={`relative w-full overflow-hidden select-none cursor-grab active:cursor-grabbing ${className}`}
    />
  );
};
