import { useEffect, useRef, useState } from 'react';
import * as THREE from 'three';
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js';
import LandingProductPages from './LandingProductPages.jsx';

const BASE_NODES = {
  tAB: { x: 0.22, y: 0, px: 13.7, dx: 0.03, py: 0, dy: 0, edgeY: 0 },
  tBC: { x: 0.515, y: 0, px: 17.3, dx: 0.03, py: 0, dy: 0, edgeY: 0 },
  tCE: { x: 0.84, y: 0, px: 11.9, dx: 0.03, py: 0, dy: 0, edgeY: 0 },
  bAD: { x: 0.34, y: 1, px: 15.1, dx: 0.03, py: 0, dy: 0, edgeY: 1 },
  bDE: { x: 0.865, y: 1, px: 18.7, dx: 0.03, py: 0, dy: 0, edgeY: 1 },
  J0: { x: 0.385, y: 0.72, px: 12.4, dx: 0.03, py: 16.2, dy: 0.05, edgeY: null },
  J1: { x: 0.48, y: 0.62, px: 16.8, dx: 0.03, py: 13.4, dy: 0.05, edgeY: null },
  J2: { x: 0.716, y: 0.49, px: 14.9, dx: 0.03, py: 19.1, dy: 0.05, edgeY: null },
};

function polygonSignedArea(pts) {
  let sum = 0;
  for (let i = 0; i < pts.length; i += 1) {
    const a = pts[i];
    const b = pts[(i + 1) % pts.length];
    sum += a.x * b.y - b.x * a.y;
  }
  return sum * 0.5;
}

function offsetPolygon(pts, inset) {
  const ccw = polygonSignedArea(pts) > 0;
  const n = pts.length;
  const out = [];
  for (let i = 0; i < n; i += 1) {
    const p0 = pts[(i - 1 + n) % n];
    const p1 = pts[i];
    const p2 = pts[(i + 1) % n];

    let dx1 = p1.x - p0.x;
    let dy1 = p1.y - p0.y;
    const len1 = Math.hypot(dx1, dy1) || 1;
    dx1 /= len1;
    dy1 /= len1;

    let dx2 = p2.x - p1.x;
    let dy2 = p2.y - p1.y;
    const len2 = Math.hypot(dx2, dy2) || 1;
    dx2 /= len2;
    dy2 /= len2;

    const nx1 = ccw ? -dy1 : dy1;
    const ny1 = ccw ? dx1 : -dx1;
    const nx2 = ccw ? -dy2 : dy2;
    const ny2 = ccw ? dx2 : -dx2;

    const a1 = { x: p1.x + nx1 * inset, y: p1.y + ny1 * inset };
    const a2 = { x: p1.x + nx2 * inset, y: p1.y + ny2 * inset };

    const det = dx1 * dy2 - dy1 * dx2;
    if (Math.abs(det) < 1e-4) {
      out.push({ x: (a1.x + a2.x) * 0.5, y: (a1.y + a2.y) * 0.5 });
    } else {
      const t = ((a2.x - a1.x) * dy2 - (a2.y - a1.y) * dx2) / det;
      const clamped = Math.max(-inset * 3, Math.min(inset * 3, t));
      out.push({ x: a1.x + dx1 * clamped, y: a1.y + dy1 * clamped });
    }
  }
  return out;
}

function buildRoundedShape(pts, radius) {
  const shape = new THREE.Shape();
  const n = pts.length;
  for (let i = 0; i < n; i += 1) {
    const prev = pts[(i - 1 + n) % n];
    const curr = pts[i];
    const next = pts[(i + 1) % n];

    const vx1 = prev.x - curr.x;
    const vy1 = prev.y - curr.y;
    const len1 = Math.hypot(vx1, vy1) || 1;

    const vx2 = next.x - curr.x;
    const vy2 = next.y - curr.y;
    const len2 = Math.hypot(vx2, vy2) || 1;

    const r = Math.min(radius, len1 * 0.42, len2 * 0.42);
    const sx = curr.x + (vx1 / len1) * r;
    const sy = curr.y + (vy1 / len1) * r;
    const ex = curr.x + (vx2 / len2) * r;
    const ey = curr.y + (vy2 / len2) * r;

    if (i === 0) shape.moveTo(sx, sy);
    else shape.lineTo(sx, sy);
    shape.quadraticCurveTo(curr.x, curr.y, ex, ey);
  }
  shape.closePath();
  return shape;
}

function mapOverlayUVs(shapeGeo, offsetX, offsetY, width, height) {
  const pos = shapeGeo.attributes.position;
  const uvs = new Float32Array(pos.count * 2);
  for (let i = 0; i < pos.count; i += 1) {
    const wx = pos.getX(i) + offsetX;
    const wy = pos.getY(i) + offsetY;
    uvs[i * 2] = wx / width + 0.5;
    uvs[i * 2 + 1] = wy / height + 0.5;
  }
  shapeGeo.setAttribute('uv', new THREE.BufferAttribute(uvs, 2));
}

function solveHomography(w, h, dstPts) {
  const src = [
    [0, 0],
    [w, 0],
    [w, h],
    [0, h],
  ];
  const A = [];
  const b = [];
  for (let i = 0; i < 4; i += 1) {
    const [sx, sy] = src[i];
    const [dx, dy] = dstPts[i];
    A.push([sx, sy, 1, 0, 0, 0, -dx * sx, -dx * sy]);
    b.push(dx);
    A.push([0, 0, 0, sx, sy, 1, -dy * sx, -dy * sy]);
    b.push(dy);
  }
  const n = 8;
  for (let i = 0; i < n; i += 1) {
    let maxRow = i;
    for (let k = i + 1; k < n; k += 1) {
      if (Math.abs(A[k][i]) > Math.abs(A[maxRow][i])) maxRow = k;
    }
    [A[i], A[maxRow]] = [A[maxRow], A[i]];
    [b[i], b[maxRow]] = [b[maxRow], b[i]];
    const piv = A[i][i] || 1e-9;
    for (let j = i; j < n; j += 1) A[i][j] /= piv;
    b[i] /= piv;
    for (let k = 0; k < n; k += 1) {
      if (k === i) continue;
      const f = A[k][i];
      for (let j = i; j < n; j += 1) A[k][j] -= f * A[i][j];
      b[k] -= f * b[i];
    }
  }
  const [h11, h12, h13, h21, h22, h23, h31, h32] = b;
  return `matrix3d(${h11},${h21},0,${h31}, ${h12},${h22},0,${h32}, 0,0,1,0, ${h13},${h23},0,1)`;
}

function easeInCubic(t) {
  return t * t * t;
}

function easeOutBack(t) {
  const c1 = 1.70158;
  const c3 = c1 + 1;
  return 1 + c3 * Math.pow(t - 1, 3) + c1 * Math.pow(t - 1, 2);
}

export default function LandingHero({
  theme = 'dark',
  onToggleTheme,
  user,
  historyCount = 0,
  onStartScanner,
  onExploreJaipurDemo,
  onNavigate,
  onLogout,
  onOpenSidebar,
}) {
  const heroStageRef = useRef(null);
  const productPagesRef = useRef(null);
  const canvasRef = useRef(null);
  const domNavRef = useRef(null);
  const domPanelRef = useRef(null);
  const domHeadlineRef = useRef(null);
  const [paperMode, setPaperMode] = useState(false);
  const [noWebgl, setNoWebgl] = useState(false);
  const [backHover, setBackHover] = useState(false);

  function scrollToProductPages() {
    productPagesRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' });
  }

  function scrollToHero() {
    window.scrollTo({ top: 0, behavior: 'smooth' });
  }

  const callbacksRef = useRef({
    onStartScanner,
    onExploreJaipurDemo,
    onNavigate,
    onLogout,
    onOpenSidebar,
  });
  callbacksRef.current = {
    onStartScanner,
    onExploreJaipurDemo,
    onNavigate,
    onLogout,
    onOpenSidebar,
  };

  const controllerRef = useRef({
    triggerShatter: null,
    triggerReassemble: null,
    setBackHovered: null,
    setStudioHovered: null,
    setPaperHovered: null,
    setNavHoverKey: null,
    updateTextures: null,
  });

  useEffect(() => {
    controllerRef.current.updateTextures?.();
  }, [user, historyCount]);

  useEffect(() => {
    const reduced =
      typeof window !== 'undefined' &&
      window.matchMedia &&
      window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    if (reduced) {
      setNoWebgl(true);
      return undefined;
    }

    const canvasEl = canvasRef.current;
    if (!canvasEl) return undefined;

    let renderer;
    try {
      renderer = new THREE.WebGLRenderer({
        canvas: canvasEl,
        antialias: true,
        powerPreference: 'high-performance',
      });
    } catch {
      setNoWebgl(true);
      return undefined;
    }

    renderer.setClearColor(0x050507, 1);
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 1.05;
    renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));

    const scene = new THREE.Scene();
    scene.background = new THREE.Color(0x050507);

    const pmrem = new THREE.PMREMGenerator(renderer);
    const envTarget = pmrem.fromScene(new RoomEnvironment(), 0.04);
    scene.environment = envTarget.texture;
    scene.environmentIntensity = 0.42;

    const keyLight = new THREE.DirectionalLight(0xdbe8ff, 1.35);
    keyLight.position.set(-700, 750, 950);
    scene.add(keyLight);

    const rimLight = new THREE.DirectionalLight(0x9fb8ff, 0.45);
    rimLight.position.set(500, -400, 600);
    scene.add(rimLight);

    const camera = new THREE.PerspectiveCamera(
      30,
      window.innerWidth / window.innerHeight,
      10,
      8000,
    );

    const rootGroup = new THREE.Group();
    scene.add(rootGroup);

    const backGroup = new THREE.Group();
    scene.add(backGroup);

    let vw = window.innerWidth;
    let vh = window.innerHeight;
    let blockW = 1200;
    let blockH = 780;
    let S = 1;
    let navW = 1200;
    let navH = 84;
    let panelW = 1200;
    let panelH = 682;
    let navY = 0;
    let panelY = 0;
    const NAV_GAP = 14;

    const shaderUniforms = {
      uPointerWorld: { value: new THREE.Vector3(9999, 9999, 0) },
      uGlowAlpha: { value: 0 },
      uScale: { value: 1 },
    };

    function createGlassMaterial({ withGlow = true, baseIridescence = 0.55 } = {}) {
      const mat = new THREE.MeshPhysicalMaterial({
        color: 0x17171b,
        roughness: 0.36,
        metalness: 0.06,
        clearcoat: 0.7,
        clearcoatRoughness: 0.12,
        specularIntensity: 0.7,
        iridescence: baseIridescence,
        iridescenceIOR: 1.3,
        iridescenceThicknessRange: [250, 650],
        envMapIntensity: 1.0,
      });
      if (withGlow) {
        mat.onBeforeCompile = (shader) => {
          shader.uniforms.uPointerWorld = shaderUniforms.uPointerWorld;
          shader.uniforms.uGlowAlpha = shaderUniforms.uGlowAlpha;
          shader.uniforms.uScale = shaderUniforms.uScale;
          shader.vertexShader =
            'varying vec3 vWorldPos;\n' +
            shader.vertexShader.replace(
              '#include <worldpos_vertex>',
              '#include <worldpos_vertex>\nvWorldPos = (modelMatrix * vec4(transformed, 1.0)).xyz;',
            );
          shader.fragmentShader =
            'varying vec3 vWorldPos;\nuniform vec3 uPointerWorld;\nuniform float uGlowAlpha;\nuniform float uScale;\n' +
            shader.fragmentShader.replace(
              '#include <emissivemap_fragment>',
              '#include <emissivemap_fragment>\nfloat dGlow = length(vWorldPos.xy - uPointerWorld.xy);\nfloat rGlow = dGlow / max(1.0, 300.0 * uScale);\ntotalEmissiveRadiance += vec3(0.42, 0.37, 0.62) * 0.16 * uGlowAlpha * exp(-1.6 * rGlow * rGlow);',
            );
        };
      }
      return mat;
    }

    const panelCanvas = document.createElement('canvas');
    const panelCtx = panelCanvas.getContext('2d');
    const panelTexture = new THREE.CanvasTexture(panelCanvas);
    panelTexture.colorSpace = THREE.SRGBColorSpace;
    panelTexture.anisotropy = 4;

    const navCanvas = document.createElement('canvas');
    const navCtx = navCanvas.getContext('2d');
    const navTexture = new THREE.CanvasTexture(navCanvas);
    navTexture.colorSpace = THREE.SRGBColorSpace;
    navTexture.anisotropy = 4;

    let studioHovered = false;
    let paperHovered = false;
    let navHoverKey = '';

    function drawNavTexture() {
      const dpr = Math.max(1.5, Math.min(window.devicePixelRatio || 1.5, 2));
      navCanvas.width = Math.max(2, Math.round(navW * dpr));
      navCanvas.height = Math.max(2, Math.round(navH * dpr));
      const ctx = navCtx;
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      ctx.clearRect(0, 0, navW, navH);

      const pad = Math.max(14, 26 * S);
      const cy = navH * 0.5;
      const mSize = Math.max(12, 16 * S);

      ctx.fillStyle = '#e2e2e8';
      ctx.beginPath();
      ctx.roundRect(pad, cy - mSize / 2, mSize, mSize, Math.max(2, 3.5 * S));
      ctx.fill();
      ctx.fillStyle = '#141418';
      ctx.fillRect(pad + mSize * 0.34, cy - mSize * 0.16, mSize * 0.32, mSize * 0.32);

      ctx.font = `500 ${Math.max(12, 15 * S)}px Inter, sans-serif`;
      ctx.fillStyle = 'rgba(255,255,255,0.92)';
      ctx.textBaseline = 'middle';
      ctx.textAlign = 'left';
      ctx.fillText('Where to Open', pad + mSize + 10 * S, cy);

      const items = [
        ['scanner', 'Scanner'],
        ['demo', 'Jaipur Demo'],
        ['history', historyCount > 0 ? `History (${historyCount})` : 'History'],
      ];
      ctx.font = `400 ${Math.max(11, 13 * S)}px Inter, sans-serif`;
      const gapLinks = Math.max(12, 22 * S);
      const widths = items.map(([, label]) => ctx.measureText(label).width);
      const totalLinksW = widths.reduce((a, b) => a + b, 0) + gapLinks * (items.length - 1);
      let lx = (navW - totalLinksW) * 0.5;
      items.forEach(([key, label], idx) => {
        ctx.fillStyle =
          navHoverKey === key ? 'rgba(255,255,255,0.98)' : 'rgba(255,255,255,0.6)';
        ctx.fillText(label, lx, cy);
        lx += widths[idx] + gapLinks;
      });

      ctx.textAlign = 'right';
      ctx.fillStyle =
        navHoverKey === 'signin' ? 'rgba(255,255,255,0.98)' : 'rgba(255,255,255,0.78)';
      ctx.fillText(user ? `${user.name.split(' ')[0]} · Sign out` : 'Sign in', navW - pad, cy);

      navTexture.needsUpdate = true;
    }

    function drawPanelTexture() {
      const dpr = Math.max(1.5, Math.min(window.devicePixelRatio || 1.5, 2));
      panelCanvas.width = Math.max(2, Math.round(panelW * dpr));
      panelCanvas.height = Math.max(2, Math.round(panelH * dpr));
      const ctx = panelCtx;
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      ctx.clearRect(0, 0, panelW, panelH);

      const x0 = Math.max(24, 64 * S);
      ctx.textAlign = 'left';
      ctx.textBaseline = 'alphabetic';
      ctx.font = `500 ${Math.max(9, 11 * S)}px Inter, sans-serif`;
      ctx.fillStyle = 'rgba(255,255,255,0.38)';
      const eyebrowText = 'LOCATION & RENT INTELLIGENCE';
      let ex = x0;
      const ey = panelH * 0.135;
      for (const ch of eyebrowText) {
        ctx.fillText(ch, ex, ey);
        ex += ctx.measureText(ch).width + 2.1 * S;
      }

      const hSize = Math.min(panelW * 0.078, panelH * 0.2);
      const hTop = panelH * 0.22 + hSize * 0.85;
      const grad = ctx.createLinearGradient(0, hTop - hSize, 0, hTop + hSize * 1.1);
      grad.addColorStop(0, '#dcdce0');
      grad.addColorStop(1, '#bdbdc3');
      ctx.font = `500 ${hSize}px Inter, sans-serif`;
      ctx.fillStyle = grad;
      ctx.fillText('Open in the', x0, hTop);
      ctx.fillText('right spot.', x0, hTop + hSize * 0.97);

      const subSize = Math.max(12, 15.5 * S);
      const subY = hTop + hSize * 0.97 + Math.max(26, 44 * S);
      ctx.font = `400 ${subSize}px Inter, sans-serif`;
      ctx.fillStyle = 'rgba(255,255,255,0.55)';
      ctx.fillText(
        'Score demand anchors, review gaps, and property comps in the browser.',
        x0,
        subY,
      );
      ctx.fillText('Live heatmaps, real listings.', x0, subY + subSize * 1.5);

      const btnW = Math.max(96, 124 * S);
      const btnH = Math.max(34, 40 * S);
      const btnY = subY + subSize * 1.5 + Math.max(22, 34 * S);
      ctx.fillStyle = studioHovered ? '#36d67e' : '#e6e6eb';
      ctx.beginPath();
      ctx.roundRect(x0, btnY, btnW, btnH, Math.max(4, 6 * S));
      ctx.fill();

      ctx.fillStyle = '#050507';
      ctx.font = `500 ${Math.max(11, 13 * S)}px Inter, sans-serif`;
      ctx.textBaseline = 'middle';
      ctx.textAlign = 'center';
      ctx.fillText('Open scanner', x0 + btnW * 0.5, btnY + btnH * 0.5 + 0.5);

      const linkX = x0 + btnW + Math.max(16, 22 * S);
      const linkText = 'Read methodology →';
      ctx.textAlign = 'left';
      ctx.fillStyle = paperHovered ? '#ffffff' : 'rgba(255,255,255,0.82)';
      ctx.fillText(linkText, linkX, btnY + btnH * 0.5 + 0.5);
      if (paperHovered) {
        const lw = ctx.measureText(linkText).width;
        ctx.fillRect(linkX, btnY + btnH * 0.5 + 8 * S, lw, Math.max(1, 1.2 * S));
      }

      const footSize = Math.max(9, 11 * S);
      const footY = panelH - Math.max(18, 28 * S);

      // Right-column product capabilities showcase across Shards C, D & E on wide layouts
      if (panelW >= 740 && panelH >= 360) {
        const rx = Math.max(x0 + 460 * S, panelW * 0.56);
        const rw = panelW - x0 - rx;
        if (rw >= 240 * S) {
          const rEyebrowY = panelH * 0.135;
          ctx.textBaseline = 'alphabetic';
          ctx.textAlign = 'left';
          ctx.font = `500 ${Math.max(9, 10.5 * S)}px Inter, sans-serif`;
          ctx.fillStyle = 'rgba(185,171,255,0.78)';
          ctx.fillText('WHAT WHERE TO OPEN ANALYZES', rx, rEyebrowY);

          const features = [
            {
              dot: '#36d67e',
              tag: 'GEOMATRIX',
              title: '4-Factor Neighborhood Scoring',
              desc: 'Sectors scored on Customer Fit, Category Activity, Competitive Headroom & Access.',
            },
            {
              dot: '#b9abff',
              tag: 'REVIEWS',
              title: 'Grounded Review Gap Mining',
              desc: 'Samples strong & weaker rivals to surface complaints, price hints & visit tasks.',
            },
            {
              dot: '#36d67e',
              tag: 'PROPERTY',
              title: 'Lease & Buy Property Comps',
              desc: 'Carpet vs super built-up asks separated cleanly from deposits & maintenance.',
            },
            {
              dot: '#b9abff',
              tag: 'FINANCE & PDF',
              title: 'Break-Even, Q&A & A4 Dossier',
              desc: 'Owner rent quotes sync across Cash-to-Open, Grounded Q&A & PDF export.',
            },
          ];

          const topStart = panelH * 0.18;
          const availH = Math.max(200, footY - 26 * S - topStart);
          const gapY = Math.max(10, 14 * S);
          const cardH = Math.min(116 * S, (availH - gapY * 3) / 4);
          const padX = Math.max(14, 18 * S);

          features.forEach((f, idx) => {
            const cyCard = topStart + idx * (cardH + gapY);
            ctx.fillStyle = 'rgba(255,255,255,0.035)';
            ctx.strokeStyle = 'rgba(255,255,255,0.11)';
            ctx.lineWidth = Math.max(1, 1.1 * S);
            ctx.beginPath();
            ctx.roundRect(rx, cyCard, rw, cardH, Math.max(8, 12 * S));
            ctx.fill();
            ctx.stroke();

            // Accent dot + tag
            const tagY = cyCard + Math.max(14, cardH * 0.25);
            ctx.fillStyle = f.dot;
            ctx.beginPath();
            ctx.arc(rx + padX + 3 * S, tagY - 3 * S, Math.max(2.4, 3 * S), 0, Math.PI * 2);
            ctx.fill();

            ctx.font = `600 ${Math.max(8.5, 10 * S)}px Inter, sans-serif`;
            ctx.fillStyle = f.dot;
            ctx.fillText(f.tag, rx + padX + 12 * S, tagY);

            // Title
            const titleY = cyCard + Math.max(30, cardH * 0.54);
            ctx.font = `600 ${Math.max(11.5, 14.5 * S)}px Inter, sans-serif`;
            ctx.fillStyle = 'rgba(255,255,255,0.94)';
            ctx.fillText(f.title, rx + padX, titleY);

            // Description (truncate gracefully if narrow)
            if (cardH >= 64 * S) {
              const descY = cyCard + Math.max(46, cardH * 0.8);
              ctx.font = `400 ${Math.max(10, 12 * S)}px Inter, sans-serif`;
              ctx.fillStyle = 'rgba(255,255,255,0.56)';
              let line = f.desc;
              const maxW = rw - padX * 2;
              while (line.length > 18 && ctx.measureText(line).width > maxW) {
                line = `${line.slice(0, -4).trimEnd()}…`;
              }
              ctx.fillText(line, rx + padX, descY);
            }
          });
        }
      }

      ctx.textBaseline = 'alphabetic';
      ctx.font = `400 ${footSize}px Inter, sans-serif`;
      ctx.fillStyle = 'rgba(255,255,255,0.34)';
      ctx.textAlign = 'left';
      ctx.fillText('© Where to Open Lab · Decision Support, Not a Guarantee', x0, footY);
      ctx.textAlign = 'right';
      ctx.fillText('Satellite · Street · Dark · Property Comps', panelW - x0, footY);

      panelTexture.needsUpdate = true;
    }

    const navOverlayMat = new THREE.MeshBasicMaterial({
      map: navTexture,
      transparent: true,
      depthWrite: false,
      polygonOffset: true,
      polygonOffsetFactor: -1,
    });

    const panelOverlayMat = new THREE.MeshBasicMaterial({
      map: panelTexture,
      transparent: true,
      depthWrite: false,
      polygonOffset: true,
      polygonOffsetFactor: -1,
    });

    const pieces = [];
    for (let i = 0; i < 6; i += 1) {
      const group = new THREE.Group();
      const mat = createGlassMaterial({ withGlow: true, baseIridescence: 0.55 });
      const solidMesh = new THREE.Mesh(new THREE.BufferGeometry(), mat);
      solidMesh.userData.pieceIndex = i;
      const overlayMesh = new THREE.Mesh(
        new THREE.BufferGeometry(),
        i === 0 ? navOverlayMat : panelOverlayMat,
      );
      group.add(solidMesh);
      group.add(overlayMesh);
      rootGroup.add(group);
      pieces.push({
        index: i,
        isNav: i === 0,
        group,
        solidMesh,
        overlayMesh,
        mat,
        restPos: new THREE.Vector3(),
        springZ: 0,
        velZ: 0,
        tipX: 0,
        velTipX: 0,
        tipY: 0,
        velTipY: 0,
        hover: 0,
        shatterVel: new THREE.Vector3(),
        shatterAxis: new THREE.Vector3(1, 0, 0),
        shatterAngle: 0,
      });
    }

    const backMat = createGlassMaterial({ withGlow: false, baseIridescence: 0.35 });
    const backSliverMesh = new THREE.Mesh(new THREE.BufferGeometry(), backMat);
    backGroup.add(backSliverMesh);
    let backSliverScale = 0;
    let backHoveredLocal = false;

    function rebuildBackSliver() {
      const k = vw / 1918;
      const ptsNorm = [
        [0.147, 0.243],
        [0.252, 0.169],
        [0.287, 0.277],
        [0.151, 0.258],
      ];
      const cxNorm = 0.219;
      const cyNorm = 0.238;
      backGroup.position.set((cxNorm - 0.5) * vw, (0.5 - cyNorm) * vh, 0);

      const pts = ptsNorm.map(([nx, ny]) => ({
        x: (nx - cxNorm) * vw,
        y: (cyNorm - ny) * vh,
      }));
      const shape = buildRoundedShape(pts, 14 * k);
      const geo = new THREE.ExtrudeGeometry(shape, {
        depth: 11 * k,
        bevelEnabled: true,
        bevelThickness: 2.2 * k,
        bevelSize: 2.2 * k,
        bevelSegments: 3,
        curveSegments: 8,
      });
      geo.translate(0, 0, -5.5 * k);
      backSliverMesh.geometry.dispose();
      backSliverMesh.geometry = geo;
    }

    const pointerNorm = { x: 0.5, y: 0.5, active: false };

    function computeCutNodes(elapsedSec) {
      const portrait = panelH > panelW * 1.05;
      const pNormX = portrait ? pointerNorm.y : pointerNorm.x;
      const pNormY = portrait ? pointerNorm.x : pointerNorm.y;

      const res = {
        TL: { x: 0, y: 0 },
        TR: { x: 1, y: 0 },
        BL: { x: 0, y: 1 },
        BR: { x: 1, y: 1 },
      };

      Object.entries(BASE_NODES).forEach(([key, cfg], idx) => {
        let nx = cfg.x + Math.sin((elapsedSec * Math.PI * 2) / cfg.px + idx * 1.3) * cfg.dx;
        let ny =
          cfg.edgeY !== null
            ? cfg.edgeY
            : cfg.y + Math.sin((elapsedSec * Math.PI * 2) / cfg.py + idx * 2.1) * cfg.dy;

        if (pointerNorm.active) {
          const vx = nx - pNormX;
          const vy = ny - pNormY;
          const dist = Math.hypot(vx, vy);
          if (dist < 0.6 && dist > 1e-4) {
            const push = 0.05 * (1 - dist / 0.6);
            nx += (vx / dist) * push;
            if (cfg.edgeY === null) ny += (vy / dist) * push;
          }
        }
        nx = Math.max(0.06, Math.min(0.94, nx));
        if (cfg.edgeY === null) ny = Math.max(0.12, Math.min(0.88, ny));
        res[key] = { x: nx, y: ny };
      });
      return res;
    }

    function panelNormToWorld(nx, ny, cx, cy) {
      const portrait = panelH > panelW * 1.05;
      const ux = portrait ? ny : nx;
      const uy = portrait ? nx : ny;
      return {
        x: (ux - 0.5) * panelW - cx,
        y: (0.5 - uy) * panelH - cy,
      };
    }

    function rebuildNavGeometry() {
      const piece = pieces[0];
      const depth = 13 * S;
      const bevel = 2.6 * S;
      const radius = 20 * S;
      const hw = navW * 0.5;
      const hh = navH * 0.5;
      const pts = [
        { x: -hw, y: hh },
        { x: hw, y: hh },
        { x: hw, y: -hh },
        { x: -hw, y: -hh },
      ];
      const shape = buildRoundedShape(pts, radius);
      const geo = new THREE.ExtrudeGeometry(shape, {
        depth,
        bevelEnabled: true,
        bevelThickness: bevel,
        bevelSize: bevel,
        bevelSegments: 3,
        curveSegments: 8,
      });
      geo.translate(0, 0, -depth * 0.5);
      const ov = new THREE.ShapeGeometry(shape, 8);
      mapOverlayUVs(ov, 0, 0, navW, navH);
      ov.translate(0, 0, depth * 0.5 + bevel + 0.35);

      piece.solidMesh.geometry.dispose();
      piece.solidMesh.geometry = geo;
      piece.overlayMesh.geometry.dispose();
      piece.overlayMesh.geometry = ov;
      piece.restPos.set(0, navY, 0);
    }

    function rebuildCellsGeometry(elapsedSec) {
      const N = computeCutNodes(elapsedSec);
      const defs = [
        [N.TL, N.tAB, N.J0, N.bAD, N.BL],
        [N.tAB, N.tBC, N.J1, N.J0],
        [N.tBC, N.tCE, N.J2, N.J1],
        [N.J0, N.J1, N.J2, N.bDE, N.bAD],
        [N.tCE, N.TR, N.BR, N.bDE, N.J2],
      ];

      const depth = 13 * S;
      const bevel = 2.6 * S;
      const radius = 20 * S;
      const gapHalf = 7 * S;

      defs.forEach((cellNodes, idx) => {
        const piece = pieces[idx + 1];
        const centroidNorm = cellNodes.reduce(
          (acc, p) => ({ x: acc.x + p.x / cellNodes.length, y: acc.y + p.y / cellNodes.length }),
          { x: 0, y: 0 },
        );
        const portrait = panelH > panelW * 1.05;
        const cxLocal = ((portrait ? centroidNorm.y : centroidNorm.x) - 0.5) * panelW;
        const cyLocal = (0.5 - (portrait ? centroidNorm.x : centroidNorm.y)) * panelH;

        const rawPts = cellNodes.map((n) => panelNormToWorld(n.x, n.y, cxLocal, cyLocal));
        const insetPts = offsetPolygon(rawPts, gapHalf);
        const shape = buildRoundedShape(insetPts, radius);

        const geo = new THREE.ExtrudeGeometry(shape, {
          depth,
          bevelEnabled: true,
          bevelThickness: bevel,
          bevelSize: bevel,
          bevelSegments: 3,
          curveSegments: 8,
        });
        geo.translate(0, 0, -depth * 0.5);

        const ov = new THREE.ShapeGeometry(shape, 8);
        mapOverlayUVs(ov, cxLocal, cyLocal, panelW, panelH);
        ov.translate(0, 0, depth * 0.5 + bevel + 0.35);

        piece.solidMesh.geometry.dispose();
        piece.solidMesh.geometry = geo;
        piece.overlayMesh.geometry.dispose();
        piece.overlayMesh.geometry = ov;
        piece.restPos.set(cxLocal, panelY + cyLocal, 0);
      });
    }

    function projectPoint(worldPt) {
      const p = worldPt.clone().project(camera);
      return [(p.x * 0.5 + 0.5) * vw, (-p.y * 0.5 + 0.5) * vh];
    }

    function syncDomHomography() {
      if (!domNavRef.current || !domPanelRef.current) return;
      rootGroup.updateMatrixWorld(true);
      const zFace = 13 * S * 0.5 + 2.6 * S + 0.4;

      const navMatWorld = pieces[0]?.group?.matrixWorld || rootGroup.matrixWorld;
      const navRest = pieces[0]?.restPos || new THREE.Vector3();
      const heroMatWorld = pieces[1]?.group?.matrixWorld || rootGroup.matrixWorld;
      const heroRest = pieces[1]?.restPos || new THREE.Vector3();

      const navCorners = [
        new THREE.Vector3(-navW * 0.5, navY + navH * 0.5, zFace),
        new THREE.Vector3(navW * 0.5, navY + navH * 0.5, zFace),
        new THREE.Vector3(navW * 0.5, navY - navH * 0.5, zFace),
        new THREE.Vector3(-navW * 0.5, navY - navH * 0.5, zFace),
      ].map((pt) => projectPoint(pt.sub(navRest).applyMatrix4(navMatWorld)));

      domNavRef.current.style.width = `${navW}px`;
      domNavRef.current.style.height = `${navH}px`;
      domNavRef.current.style.transform = solveHomography(navW, navH, navCorners);

      const panelCorners = [
        new THREE.Vector3(-panelW * 0.5, panelY + panelH * 0.5, zFace),
        new THREE.Vector3(panelW * 0.5, panelY + panelH * 0.5, zFace),
        new THREE.Vector3(panelW * 0.5, panelY - panelH * 0.5, zFace),
        new THREE.Vector3(-panelW * 0.5, panelY - panelH * 0.5, zFace),
      ].map((pt) => projectPoint(pt.sub(heroRest).applyMatrix4(heroMatWorld)));

      domPanelRef.current.style.width = `${panelW}px`;
      domPanelRef.current.style.height = `${panelH}px`;
      domPanelRef.current.style.transform = solveHomography(panelW, panelH, panelCorners);
    }

    function handleResize() {
      vw = window.innerWidth;
      vh = window.innerHeight;
      const isPhone = vw < 640;
      const mx = isPhone ? 16 : vw * 0.055;
      const my = isPhone ? 16 : vh * 0.085;

      blockW = Math.max(240, vw - 2 * mx);
      blockH = Math.max(320, vh - 2 * my);
      S = blockW / 1730;
      shaderUniforms.uScale.value = S;

      navW = blockW;
      navH = blockH * 0.108;
      panelW = blockW;
      panelH = blockH - navH - NAV_GAP;
      navY = blockH * 0.5 - navH * 0.5;
      panelY = -blockH * 0.5 + panelH * 0.5;

      document.documentElement.style.setProperty('--s', `${S}px`);
      if (domHeadlineRef.current) {
        domHeadlineRef.current.style.fontSize = `${Math.min(panelW * 0.078, panelH * 0.2)}px`;
      }

      renderer.setSize(vw, vh, false);
      camera.aspect = vw / vh;
      camera.position.set(0, 0, (vh * 0.5) / Math.tan((15 * Math.PI) / 180));
      camera.updateProjectionMatrix();

      drawNavTexture();
      drawPanelTexture();
      rebuildNavGeometry();
      rebuildCellsGeometry(0);
      rebuildBackSliver();
      syncDomHomography();
    }

    let state = 'flyin';
    let animTime = 0;
    const FLY_DUR = 0.72;
    const STAGGER = 0.03;

    function seedTrajectory() {
      pieces.forEach((p, idx) => {
        const angle = Math.atan2(p.restPos.y, p.restPos.x || 1);
        const speedOut = (220 + ((idx * 97) % 190)) * S;
        p.shatterVel.set(
          Math.cos(angle) * speedOut + (idx - 2.5) * 35 * S,
          Math.sin(angle) * speedOut - 180 * S,
          (420 + ((idx * 131) % 380)) * S,
        );
        p.shatterAxis
          .set(Math.sin(idx * 2.3 + 1), Math.cos(idx * 1.7 + 0.5), Math.sin(idx * 3.1))
          .normalize();
        p.shatterAngle = 2.0 + ((idx * 53) % 160) / 100;
      });
    }

    controllerRef.current = {
      triggerShatter: () => {
        if (state !== 'idle') return;
        seedTrajectory();
        state = 'shatter';
        animTime = 0;
      },
      triggerReassemble: () => {
        if (state !== 'paper') return;
        setPaperMode(false);
        state = 'flyin';
        animTime = 0;
      },
      setBackHovered: (v) => {
        backHoveredLocal = v;
        setBackHover(v);
      },
      setStudioHovered: (v) => {
        studioHovered = v;
        drawPanelTexture();
      },
      setPaperHovered: (v) => {
        paperHovered = v;
        drawPanelTexture();
      },
      setNavHoverKey: (k) => {
        navHoverKey = k;
        drawNavTexture();
      },
      updateTextures: () => {
        drawNavTexture();
        drawPanelTexture();
      },
    };

    const pointerNdc = new THREE.Vector2(99, 99);
    const raycaster = new THREE.Raycaster();
    const worldPlane = new THREE.Plane(new THREE.Vector3(0, 0, 1), 0);
    const pointerWorld = new THREE.Vector3();
    let hoveredIdx = -1;
    const hoveredLocalHit = new THREE.Vector3();
    let pointerInside = false;

    const onPointerMove = (e) => {
      const rect = heroStageRef.current?.getBoundingClientRect();
      if (rect && (e.clientY < rect.top || e.clientY > rect.bottom)) {
        pointerInside = false;
        hoveredIdx = -1;
        pointerNorm.active = false;
        return;
      }
      const localX = rect ? e.clientX - rect.left : e.clientX;
      const localY = rect ? e.clientY - rect.top : e.clientY;
      pointerInside = true;
      pointerNdc.set((localX / vw) * 2 - 1, -(localY / vh) * 2 + 1);
      pointerNorm.active = true;
      pointerNorm.x = localX / vw;
      pointerNorm.y = localY / vh;
    };
    const onPointerLeave = () => {
      pointerInside = false;
      hoveredIdx = -1;
      pointerNorm.active = false;
    };

    window.addEventListener('pointermove', onPointerMove);
    window.addEventListener('pointerleave', onPointerLeave);
    window.addEventListener('resize', handleResize);

    handleResize();
    seedTrajectory();

    let rafId = 0;
    let lastTime = performance.now();
    let lastCutRebuild = 0;
    let tiltX = 0;
    let tiltY = 0;
    let backTipX = 0;
    let backTipY = 0;

    function animate(now) {
      const dt = Math.min((now - lastTime) / 1000, 0.05);
      lastTime = now;
      const elapsed = now / 1000;

      if ((state === 'idle' || state === 'flyin') && now - lastCutRebuild >= 22) {
        lastCutRebuild = now;
        rebuildCellsGeometry(elapsed);
      }

      const txNorm = pointerInside ? pointerNdc.x : 0;
      const tyNorm = pointerInside ? pointerNdc.y : 0;
      const targetRotY = (txNorm * 2.0 - 0.3) * (Math.PI / 180);
      const targetRotX = (-tyNorm * 1.6 + 0.25) * (Math.PI / 180);
      const alphaTilt = 1 - Math.exp(-dt / 0.36);
      tiltX += (targetRotX - tiltX) * alphaTilt;
      tiltY += (targetRotY - tiltY) * alphaTilt;
      rootGroup.rotation.set(tiltX, tiltY, 0);

      if (pointerInside && state === 'idle') {
        raycaster.setFromCamera(pointerNdc, camera);
        if (raycaster.ray.intersectPlane(worldPlane, pointerWorld)) {
          shaderUniforms.uPointerWorld.value.copy(pointerWorld);
        }
        shaderUniforms.uGlowAlpha.value +=
          (1 - shaderUniforms.uGlowAlpha.value) * (1 - Math.exp(-dt / 0.14));

        const hits = raycaster.intersectObjects(
          pieces.map((p) => p.solidMesh),
          false,
        );
        if (hits.length > 0) {
          const hit = hits[0];
          hoveredIdx = hit.object.userData.pieceIndex;
          hoveredLocalHit.copy(hit.point).sub(pieces[hoveredIdx].restPos);
        } else {
          hoveredIdx = -1;
        }
      } else {
        hoveredIdx = -1;
        shaderUniforms.uGlowAlpha.value +=
          (0 - shaderUniforms.uGlowAlpha.value) * (1 - Math.exp(-dt / 0.14));
      }

      if (state === 'shatter') {
        animTime += dt;
        if (animTime >= 0.28) {
          setPaperMode(true);
        }
        let allDone = true;
        pieces.forEach((p, idx) => {
          const localT = Math.max(0, Math.min(1, (animTime - idx * STAGGER) / FLY_DUR));
          if (localT < 1) allDone = false;
          const e = easeInCubic(localT);
          p.group.position.set(
            p.restPos.x + p.shatterVel.x * e,
            p.restPos.y + p.shatterVel.y * e - 420 * S * e * e,
            p.restPos.z + p.shatterVel.z * e,
          );
          p.group.setRotationFromAxisAngle(p.shatterAxis, p.shatterAngle * e);
        });
        backSliverScale = Math.min(1, Math.max(0, (animTime - 0.3) / 0.35));
        if (allDone && animTime >= FLY_DUR + pieces.length * STAGGER) {
          state = 'paper';
        }
      } else if (state === 'flyin') {
        animTime += dt;
        backSliverScale = Math.max(0, backSliverScale - dt * 4);
        let allDone = true;
        pieces.forEach((p, idx) => {
          const localT = Math.max(0, Math.min(1, (animTime - idx * STAGGER) / FLY_DUR));
          if (localT < 1) allDone = false;
          const rem = 1 - easeOutBack(localT);
          p.group.position.set(
            p.restPos.x + p.shatterVel.x * rem,
            p.restPos.y + p.shatterVel.y * rem - 360 * S * Math.max(0, rem) * rem,
            p.restPos.z + p.shatterVel.z * rem,
          );
          p.group.setRotationFromAxisAngle(p.shatterAxis, p.shatterAngle * rem);
        });
        if (allDone) state = 'idle';
      } else if (state === 'paper') {
        backSliverScale = Math.min(1, backSliverScale + dt * 4);
      }

      pieces.forEach((p) => {
        p.group.visible = state !== 'paper';
      });

      if (state === 'idle') {
        const kSpr = 170;
        const cSpr = 22;
        pieces.forEach((p, idx) => {
          const isHot = idx === hoveredIdx;
          const targetZ = isHot ? (p.isNav ? 10 * S : 16 * S) : 0;
          const targetTipX = isHot ? Math.max(-0.045, Math.min(0.045, -hoveredLocalHit.y / 1600)) : 0;
          const targetTipY = isHot ? Math.max(-0.045, Math.min(0.045, hoveredLocalHit.x / 1800)) : 0;

          p.velZ += ((targetZ - p.springZ) * kSpr - p.velZ * cSpr) * dt;
          p.springZ += p.velZ * dt;

          p.velTipX += ((targetTipX - p.tipX) * kSpr - p.velTipX * cSpr) * dt;
          p.tipX += p.velTipX * dt;
          p.velTipY += ((targetTipY - p.tipY) * kSpr - p.velTipY * cSpr) * dt;
          p.tipY += p.velTipY * dt;

          p.group.position.set(p.restPos.x, p.restPos.y, p.restPos.z + p.springZ);
          p.group.rotation.set(p.tipX, p.tipY, 0);

          const hTarget = isHot ? 1 : 0;
          p.hover += (hTarget - p.hover) * (1 - Math.exp(-dt / 0.16));
          p.mat.iridescence = 0.55 + 0.45 * p.hover;
          p.mat.envMapIntensity = 1.0 + 0.9 * p.hover;
        });
        syncDomHomography();
      }

      backGroup.visible = backSliverScale > 0.01;
      if (backGroup.visible) {
        const wobbleX = Math.sin(elapsed * Math.PI * 2 * 0.95) * 0.014;
        const wobbleY = Math.cos(elapsed * Math.PI * 2 * 0.78) * 0.015;
        const tipTargetY = backHoveredLocal && pointerInside ? pointerNdc.x * 0.05 : 0;
        const tipTargetX = backHoveredLocal && pointerInside ? -pointerNdc.y * 0.05 : 0;
        backTipX += (tipTargetX - backTipX) * (1 - Math.exp(-dt / 0.18));
        backTipY += (tipTargetY - backTipY) * (1 - Math.exp(-dt / 0.18));

        backGroup.scale.setScalar(easeOutBack(backSliverScale));
        backGroup.rotation.set(0.08 + wobbleX + backTipX, -0.16 + wobbleY + backTipY, 0);
        backMat.iridescence = backHoveredLocal ? 0.85 : 0.35;
        backMat.envMapIntensity = backHoveredLocal ? 1.7 : 1.0;
      }

      renderer.render(scene, camera);
      rafId = requestAnimationFrame(animate);
    }

    rafId = requestAnimationFrame(animate);

    return () => {
      cancelAnimationFrame(rafId);
      window.removeEventListener('pointermove', onPointerMove);
      window.removeEventListener('pointerleave', onPointerLeave);
      window.removeEventListener('resize', handleResize);
      pieces.forEach((p) => {
        p.solidMesh.geometry.dispose();
        p.overlayMesh.geometry.dispose();
        p.mat.dispose();
      });
      backSliverMesh.geometry.dispose();
      backMat.dispose();
      navOverlayMat.dispose();
      panelOverlayMat.dispose();
      navTexture.dispose();
      panelTexture.dispose();
      envTarget.dispose();
      pmrem.dispose();
      renderer.dispose();
    };
  }, []);

  if (noWebgl) {
    return (
      <div className="min-h-screen bg-[#050507] text-white overflow-x-hidden">
        <main
          data-keep-dark="true"
          className="min-h-screen bg-[#050507] text-white flex flex-col gap-3.5 px-[5.5vw] py-[8.5vh]"
        >
        <header className="glass-slab h-16 px-7 flex items-center justify-between">
          <div className="flex items-center gap-2.5">
            <span className="w-4 h-4 rounded-[4px] bg-[#e2e2e8] flex items-center justify-center">
              <span className="w-1.5 h-1.5 bg-[#141418]" />
            </span>
            <span className="text-sm font-medium">Where to Open</span>
          </div>
          <div className="flex items-center gap-5 text-xs text-white/60">
            <button type="button" onClick={onStartScanner} className="hover:text-white cursor-pointer">
              Scanner
            </button>
            <button type="button" onClick={onExploreJaipurDemo} className="hover:text-white cursor-pointer">
              Jaipur Demo
            </button>
            <button type="button" onClick={onOpenSidebar} className="hover:text-white cursor-pointer">
              History ({historyCount})
            </button>
          </div>
          <button
            type="button"
            onClick={() => (user ? onLogout() : onNavigate('login'))}
            className="text-xs text-white/80 hover:text-white cursor-pointer"
          >
            {user ? `Sign out (${user.name.split(' ')[0]})` : 'Sign in'}
          </button>
        </header>

        <section className="glass-slab flex-1 p-10 sm:p-16 flex flex-col justify-between">
          {!paperMode ? (
            <div className="grid grid-cols-1 lg:grid-cols-12 gap-8 items-center">
              <div className="lg:col-span-6">
                <p className="text-[11px] tracking-[0.2em] text-white/38 uppercase mb-5">
                  LOCATION &amp; RENT INTELLIGENCE
                </p>
                <h1 className="facet-headline text-5xl sm:text-7xl font-medium tracking-[-0.045em] leading-[0.97] mb-5">
                  Open in the
                  <br />
                  right spot.
                </h1>
                <p className="text-sm sm:text-base text-white/55 max-w-lg leading-relaxed mb-8">
                  Score demand anchors, review gaps, and property comps in the browser. Live
                  heatmaps, real listings.
                </p>
                <div className="flex items-center gap-5">
                  <button
                    type="button"
                    onClick={onStartScanner}
                    className="studio-pill h-10 px-6 text-xs cursor-pointer"
                  >
                    Open scanner
                  </button>
                  <button
                    type="button"
                    onClick={() => setPaperMode(true)}
                    className="text-xs font-medium text-white/80 hover:underline cursor-pointer"
                  >
                    Read methodology →
                  </button>
                </div>
              </div>
              <div className="lg:col-span-6 grid grid-cols-1 sm:grid-cols-2 gap-3">
                {[
                  ['GEOMATRIX', '#36d67e', '4-Factor Neighborhood Scoring', 'Scores sectors on Customer Fit, Category Activity, Competitive Headroom & Access.'],
                  ['REVIEWS', '#b9abff', 'Grounded Review Gap Mining', 'Samples strong & weaker rivals to surface complaints, price hints & visit tasks.'],
                  ['PROPERTY', '#36d67e', 'Lease & Buy Property Comps', 'Carpet vs super built-up asks separated cleanly from deposits & maintenance.'],
                  ['FINANCE & PDF', '#b9abff', 'Break-Even, Q&A & A4 Dossier', 'Owner rent quotes sync across Cash-to-Open, Grounded Q&A & PDF export.'],
                ].map(([tag, color, title, desc]) => (
                  <div key={tag} className="glass-subslab p-4 space-y-1.5">
                    <div className="flex items-center gap-1.5 text-[10px] font-semibold tracking-wider" style={{ color }}>
                      <span className="w-1.5 h-1.5 rounded-full" style={{ background: color }} />
                      {tag}
                    </div>
                    <div className="text-sm font-semibold text-white">{title}</div>
                    <p className="text-xs text-white/55 leading-relaxed">{desc}</p>
                  </div>
                ))}
              </div>
            </div>
          ) : (
            <div className="max-w-xl mx-auto py-8 space-y-5">
              <button
                type="button"
                onClick={() => setPaperMode(false)}
                className="text-xs text-[#b9abff] hover:underline cursor-pointer"
              >
                ← Back
              </button>
              <h2 className="text-2xl font-semibold">Real-time site selection, in five terms.</h2>
              <p className="text-xs leading-relaxed text-white/60">
                <strong className="text-white">Demand Anchors</strong> — Proximity to colleges,
                offices, and transit nodes driving predictable pedestrian footfall.
              </p>
              <p className="text-xs leading-relaxed text-white/60">
                <strong className="text-white">Review Gaps</strong> — Grounded complaints inside
                &lt;4.0★ nearby listings highlighting unmet customer expectations.
              </p>
              <p className="text-xs leading-relaxed text-white/60">
                <strong className="text-white">Comparable Rents</strong> — Individual commercial
                lease &amp; sale asks separated cleanly between carpet and super built-up areas.
              </p>
              <p className="text-xs leading-relaxed text-white/60">
                <strong className="text-white">Break-Even Parity</strong> — Owner-quoted lease or
                purchase assumptions synchronized across inspector, Q&amp;A, and PDF exports.
              </p>
              <p className="text-xs leading-relaxed text-white/60">
                <strong className="text-white">Sub-Zone Drilldown</strong> — Splitting capped high
                density cells into 2×2 micro-grids strictly within parent bounds.
              </p>
            </div>
          )}
          <div className="flex justify-between text-[11px] text-white/35">
            <span>© Where to Open Lab</span>
            <button
              type="button"
              onClick={scrollToProductPages}
              className="text-[#b9abff] hover:underline cursor-pointer"
            >
              Product guide &amp; features ↓
            </button>
          </div>
        </section>
      </main>
        <div ref={productPagesRef}>
          <LandingProductPages
            theme={theme}
            onToggleTheme={onToggleTheme}
            onStartScanner={onStartScanner}
            onExploreJaipurDemo={onExploreJaipurDemo}
            onNavigate={onNavigate}
            onScrollToHero={scrollToHero}
          />
        </div>
      </div>
    );
  }

  return (
    <div className="min-h-screen w-full overflow-x-hidden bg-[#050507] text-white">
      <section
        ref={heroStageRef}
        data-keep-dark="true"
        className="relative w-full h-screen overflow-hidden bg-[#050507] text-white select-none"
      >
        <canvas ref={canvasRef} className="absolute inset-0 w-full h-full block z-[1]" />

        {/* Homography-Mapped Interactive Selectable DOM Layer */}
        {!paperMode && (
          <div className="absolute inset-0 z-[5] pointer-events-none overflow-hidden">
          <div
            ref={domNavRef}
            className="absolute left-0 top-0 origin-top-left pointer-events-auto flex items-center justify-between"
            style={{ padding: '0 calc(26 * var(--s, 1px))' }}
          >
            <button
              type="button"
              onClick={() => callbacksRef.current.onNavigate('landing')}
              className="h-full px-3 text-transparent bg-transparent border-0 cursor-pointer"
              aria-label="Where to Open"
            >
              Where to Open
            </button>

            <div className="flex items-center gap-5 h-full">
              <button
                type="button"
                onMouseEnter={() => controllerRef.current.setNavHoverKey?.('scanner')}
                onMouseLeave={() => controllerRef.current.setNavHoverKey?.('')}
                onClick={() => callbacksRef.current.onStartScanner()}
                className="h-full px-2 text-transparent bg-transparent border-0 cursor-pointer"
              >
                Scanner
              </button>
              <button
                type="button"
                onMouseEnter={() => controllerRef.current.setNavHoverKey?.('demo')}
                onMouseLeave={() => controllerRef.current.setNavHoverKey?.('')}
                onClick={() => callbacksRef.current.onExploreJaipurDemo()}
                className="h-full px-2 text-transparent bg-transparent border-0 cursor-pointer"
              >
                Jaipur Demo
              </button>
              <button
                type="button"
                onMouseEnter={() => controllerRef.current.setNavHoverKey?.('history')}
                onMouseLeave={() => controllerRef.current.setNavHoverKey?.('')}
                onClick={() => callbacksRef.current.onOpenSidebar()}
                className="h-full px-2 text-transparent bg-transparent border-0 cursor-pointer"
              >
                History
              </button>
            </div>

            <button
              type="button"
              onMouseEnter={() => controllerRef.current.setNavHoverKey?.('signin')}
              onMouseLeave={() => controllerRef.current.setNavHoverKey?.('')}
              onClick={() =>
                user ? callbacksRef.current.onLogout() : callbacksRef.current.onNavigate('login')
              }
              className="h-full px-3 text-transparent bg-transparent border-0 cursor-pointer"
            >
              {user ? 'Sign out' : 'Sign in'}
            </button>
          </div>

          <div
            ref={domPanelRef}
            className="absolute left-0 top-0 origin-top-left pointer-events-auto select-text text-transparent"
          >
            <p
              className="absolute uppercase m-0"
              style={{
                left: 'max(24px, calc(64 * var(--s, 1px)))',
                top: '13.5%',
                fontSize: 'max(9px, calc(11 * var(--s, 1px)))',
                letterSpacing: '0.2em',
              }}
            >
              LOCATION &amp; RENT INTELLIGENCE
            </p>
            <h1
              ref={domHeadlineRef}
              className="absolute m-0 font-medium tracking-[-0.045em] leading-[0.97]"
              style={{
                left: 'max(24px, calc(64 * var(--s, 1px)))',
                top: '21%',
              }}
            >
              Open in the
              <br />
              right spot.
            </h1>
            <p
              className="absolute m-0"
              style={{
                left: 'max(24px, calc(64 * var(--s, 1px)))',
                top: '53%',
                fontSize: 'max(12px, calc(15.5 * var(--s, 1px)))',
                lineHeight: 1.5,
              }}
            >
              Score demand anchors, review gaps, and property comps in the browser.
              <br />
              Live heatmaps, real listings.
            </p>
            <div
              className="absolute flex items-center"
              style={{
                left: 'max(24px, calc(64 * var(--s, 1px)))',
                top: '67.5%',
                gap: 'max(16px, calc(22 * var(--s, 1px)))',
              }}
            >
              <button
                type="button"
                onMouseEnter={() => controllerRef.current.setStudioHovered?.(true)}
                onMouseLeave={() => controllerRef.current.setStudioHovered?.(false)}
                onClick={() => callbacksRef.current.onStartScanner()}
                className="bg-transparent border-0 cursor-pointer text-transparent"
                style={{
                  width: 'max(96px, calc(124 * var(--s, 1px)))',
                  height: 'max(34px, calc(40 * var(--s, 1px)))',
                }}
              >
                Open scanner
              </button>
              <button
                type="button"
                onMouseEnter={() => controllerRef.current.setPaperHovered?.(true)}
                onMouseLeave={() => controllerRef.current.setPaperHovered?.(false)}
                onClick={() => controllerRef.current.triggerShatter?.()}
                className="bg-transparent border-0 cursor-pointer text-transparent py-2"
              >
                Read methodology →
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Shattered 5-Terms Methodology View */}
      <section
        aria-hidden={!paperMode}
        className={`absolute inset-0 z-[12] transition-opacity ${
          paperMode
            ? 'opacity-100 duration-400 pointer-events-auto'
            : 'opacity-0 duration-250 pointer-events-none'
        }`}
      >
        <button
          type="button"
          onMouseEnter={() => controllerRef.current.setBackHovered?.(true)}
          onMouseLeave={() => controllerRef.current.setBackHovered?.(false)}
          onClick={() => controllerRef.current.triggerReassemble?.()}
          className={`absolute left-[21.9%] top-[23.8%] -translate-x-1/2 -translate-y-1/2 z-[20] bg-transparent border-0 px-5 py-3 font-medium cursor-pointer transition-colors ${
            backHover ? 'text-[#b9abff]' : 'text-white'
          }`}
          style={{ fontSize: 'clamp(12px, 0.66vw, 16px)' }}
        >
          ← Back
        </button>

        <div
          className="absolute left-[10%] w-[80%] sm:left-[32.4%] sm:w-[33.9%]"
          style={{ top: 'calc(35.9% - 1.36vw)' }}
        >
          <h2
            className="text-white font-semibold tracking-[-0.022em] mb-[1.4vw]"
            style={{ fontSize: 'clamp(18px, 1.36vw, 32px)' }}
          >
            Real-time site selection, in five terms.
          </h2>
          <div className="flex flex-col gap-[1.05vw]">
            {[
              [
                'Demand anchors',
                'Colleges, offices, and transit hubs mapped across every cell as verifiable proxies for organic street footfall.',
              ],
              [
                'Quality gap',
                'Identifies crowded corridors where sub-4.0★ rival ratings reveal underserved customer expectations.',
              ],
              [
                'Comparable asks',
                'On-demand lease and purchase property listings validated deterministically with carpet vs super built-up separation.',
              ],
              [
                'Applied break-even',
                'Whole-customer daily thresholds driven by one shared assumption across zone cards, Q&A, and A4 PDF reports.',
              ],
              [
                'Bounded subdivision',
                'Splits high-density capped zones into 2×2 micro-grids without ever leaking out-of-bounds listings across boundaries.',
              ],
            ].map(([term, desc]) => (
              <p
                key={term}
                className="m-0 leading-[1.72] text-white/60"
                style={{ fontSize: 'clamp(12px, 0.73vw, 18px)' }}
              >
                <strong className="text-white font-semibold">{term}</strong> — {desc}
              </p>
            ))}
          </div>
        </div>
      </section>

        {/* Scroll Trigger into Product Guide Pages */}
        <button
          type="button"
          onClick={scrollToProductPages}
          className="absolute bottom-3.5 left-1/2 -translate-x-1/2 z-[14] inline-flex items-center gap-1.5 rounded-full bg-[#17171b]/88 hover:bg-[#222229] border border-white/[0.16] px-4 py-1.5 text-[11.5px] font-medium text-[#dcdce0] hover:text-white shadow-lg backdrop-blur-md transition cursor-pointer"
        >
          <span>Explore product pages</span>
          <span className="material-symbols-outlined text-[15px] text-[#36d67e]">
            keyboard_arrow_down
          </span>
        </button>
      </section>

      <div ref={productPagesRef}>
        <LandingProductPages
          theme={theme}
          onToggleTheme={onToggleTheme}
          onStartScanner={onStartScanner}
          onExploreJaipurDemo={onExploreJaipurDemo}
          onNavigate={onNavigate}
          onScrollToHero={scrollToHero}
        />
      </div>
    </div>
  );
}
