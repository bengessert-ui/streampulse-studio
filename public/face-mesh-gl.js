// ==========================================================================
// STREAMPULSE STUDIO - WEBGL2 468-VERTEX / 898-TRIANGLE 3D UV FACE-MESH ENGINE (v6.0.0)
// Maps 32 built-in 512x512 3D Face-Paint / Skin Masks + ANY Custom/Online PNG Texture
// directly onto Google MediaPipe's canonical 468-vertex 3D face mesh in real time!
// Deforms pixel-perfectly with head turns (yaw/pitch/roll), blinking, smiling & talking,
// with real 3D normal specular shading (Gold, Chrome, Iron, Cyber, Ice, Neon, etc.)!
// ==========================================================================
(function (root) {
  'use strict';

  const VERT_SRC = `#version 300 es
    layout(location = 0) in vec3 aPos;
    layout(location = 1) in vec2 aUv;
    layout(location = 2) in vec3 aNormal;
    layout(location = 3) in float aEdgeAlpha;
    out vec2 vUv;
    out vec3 vNormal;
    out float vEdgeAlpha;
    out vec2 vScreenUv;
    void main() {
      vUv = aUv;
      vNormal = aNormal;
      vEdgeAlpha = aEdgeAlpha;
      vScreenUv = vec2(aPos.x * 0.5 + 0.5, 0.5 - aPos.y * 0.5);
      gl_Position = vec4(aPos.x, aPos.y, clamp(aPos.z * 0.5, -0.85, 0.85), 1.0);
    }
  `;

  const FRAG_SRC = `#version 300 es
    precision highp float;
    uniform sampler2D uTex;
    uniform sampler2D uVideoTex;
    uniform float uHasVideo;
    uniform float uMirrorVideo;
    uniform vec2 uCropOffset;
    uniform vec2 uCropScale;
    uniform float uOpacity;
    uniform float uMetallic;
    uniform float uEmissive;
    uniform float uTime;
    in vec2 vUv;
    in vec3 vNormal;
    in float vEdgeAlpha;
    in vec2 vScreenUv;
    out vec4 outColor;

    vec3 softLight(vec3 base, vec3 blend) {
      return mix(
        2.0 * base * blend + base * base * (1.0 - 2.0 * blend),
        sqrt(max(base, vec3(0.0001))) * (2.0 * blend - 1.0) + 2.0 * base * (1.0 - blend),
        step(0.5, blend)
      );
    }

    void main() {
      vec4 tex = texture(uTex, vUv);
      float maskA = tex.a * vEdgeAlpha;
      if (maskA < 0.015) discard;

      // Smooth interpolated per-vertex 3D normals (zero low-poly faceting!)
      vec3 n = normalize(vNormal);
      if (n.z < 0.0) n = -n;

      vec3 lightDir = normalize(vec3(0.28, 0.42, 0.86));
      float diff = max(0.38, dot(n, lightDir));
      vec3 halfVec = normalize(lightDir + vec3(0.0, 0.0, 1.0));
      float spec = pow(max(0.0, dot(n, halfVec)), mix(12.0, 42.0, uMetallic));
      float rim = pow(1.0 - max(0.0, n.z), 2.4);

      vec3 rgb = tex.rgb * mix(0.84 + diff * 0.28, 0.55 + diff * 0.65, uMetallic);

      // Snapchat-grade real skin texture & room-lighting blending!
      if (uHasVideo > 0.5) {
        vec2 suv = clamp(vScreenUv, vec2(0.001), vec2(0.999));
        if (uMirrorVideo > 0.5) suv.x = 1.0 - suv.x;
        suv = clamp(uCropOffset + suv * uCropScale, vec2(0.001), vec2(0.999));
        vec3 camRgb = texture(uVideoTex, suv).rgb;
        float skinLuma = clamp(dot(camRgb, vec3(0.299, 0.587, 0.114)), 0.18, 1.25);
        // Face-paints preserve natural facial shadows, pores & ambient lighting; metallics pick up room color!
        vec3 skinLit = mix(rgb * (0.52 + skinLuma * 0.72), softLight(camRgb, rgb), 0.36);
        vec3 metalEnv = rgb * mix(vec3(1.0), camRgb * 1.45 + vec3(0.25), 0.35) + rim * camRgb * 0.38;
        rgb = mix(skinLit, metalEnv, uMetallic);
      }

      rgb += vec3(1.0, 0.98, 0.95) * spec * (0.12 + uMetallic * 0.78);
      if (uEmissive > 0.01) {
        float pulse = 0.86 + 0.14 * sin(uTime * 4.5);
        rgb = mix(rgb, tex.rgb * (1.28 * pulse), uEmissive);
      }

      float alpha = clamp(maskA * uOpacity, 0.0, 1.0);
      outColor = vec4(clamp(rgb, 0.0, 1.0), alpha);
    }
  `;

  // Exact MediaPipe canonical outer face oval & inner eye/mouth rings for seamless geometric cutouts & edge feathering!
  const OUTER_OVAL_SET = new Set([
    10, 338, 297, 332, 284, 251, 389, 356, 454, 323, 361, 288,
    397, 365, 379, 378, 400, 377, 152, 148, 176, 149, 150, 136,
    172, 58, 132, 93, 234, 127, 162, 21, 54, 103, 67, 109
  ]);
  const LEFT_EYE_RING = new Set([33, 246, 161, 160, 159, 158, 157, 173, 133, 155, 154, 153, 145, 144, 163, 7]);
  const RIGHT_EYE_RING = new Set([263, 466, 388, 387, 386, 385, 384, 398, 362, 382, 381, 380, 374, 373, 390, 249]);
  const INNER_LIPS_RING = new Set([78, 191, 80, 81, 82, 13, 312, 311, 310, 415, 308, 324, 318, 402, 317, 14, 87, 178, 88, 95]);

  function buildCleanMeshTopology(topo) {
    const rawTris = topo.TRIANGLES;
    const kept = [];
    // Build adjacency list & strip triangles that span INSIDE the eyes or open mouth!
    const adj = Array.from({ length: 468 }, () => new Set());
    for (let i = 0; i < rawTris.length; i += 3) {
      const a = rawTris[i], b = rawTris[i + 1], c = rawTris[i + 2];
      const inLEye = LEFT_EYE_RING.has(a) && LEFT_EYE_RING.has(b) && LEFT_EYE_RING.has(c);
      const inREye = RIGHT_EYE_RING.has(a) && RIGHT_EYE_RING.has(b) && RIGHT_EYE_RING.has(c);
      const inMouth = INNER_LIPS_RING.has(a) && INNER_LIPS_RING.has(b) && INNER_LIPS_RING.has(c);
      if (inLEye || inREye || inMouth) continue; // Real eyes & open mouth ALWAYS show through!
      kept.push(a, b, c);
      adj[a].add(b); adj[a].add(c);
      adj[b].add(a); adj[b].add(c);
      adj[c].add(a); adj[c].add(b);
    }

    // BFS ring distance from outer oval for silky-smooth hairline/jawline feathering!
    const distOval = new Int16Array(468).fill(99);
    const q = [];
    OUTER_OVAL_SET.forEach((v) => { distOval[v] = 0; q.push(v); });
    for (let head = 0; head < q.length; head++) {
      const cur = q[head];
      const d = distOval[cur] + 1;
      if (d > 3) continue;
      adj[cur].forEach((nb) => {
        if (distOval[nb] > d) { distOval[nb] = d; q.push(nb); }
      });
    }

    const edgeAlpha = new Float32Array(468);
    for (let i = 0; i < 468; i++) {
      let a = distOval[i] === 0 ? 0.0 : distOval[i] === 1 ? 0.48 : distOval[i] === 2 ? 0.86 : 1.0;
      if (LEFT_EYE_RING.has(i) || RIGHT_EYE_RING.has(i)) a *= 0.25;
      if (INNER_LIPS_RING.has(i)) a *= 0.18;
      edgeAlpha[i] = a;
    }

    return { triangles: new Uint16Array(kept), edgeAlpha };
  }

  // Exact canonical UV coordinates (512x512 space) verified from canonical_face_model.obj
  const S = 512;
  const P = {
    leX: 0.348 * S, leY: 0.378 * S, // Left eye center
    reX: 0.652 * S, reY: 0.378 * S, // Right eye center
    nbX: 0.500 * S, nbY: 0.352 * S, // Nose bridge
    ntX: 0.500 * S, ntY: 0.547 * S, // Nose tip
    fhX: 0.500 * S, fhY: 0.145 * S, // Forehead
    chX: 0.500 * S, chY: 0.910 * S, // Chin
    lcX: 0.277 * S, lcY: 0.532 * S, // Left cheek
    rcX: 0.723 * S, rcY: 0.532 * S, // Right cheek
    mX: 0.500 * S, mY: 0.695 * S,   // Mouth center
    mlX: 0.382 * S, mrX: 0.618 * S, // Mouth corners
    lbX: 0.327 * S, lbY: 0.258 * S, // Left brow
    rbX: 0.673 * S, rbY: 0.258 * S  // Right brow
  };

  function punchEyeAndMouthHoles(ctx, opts = {}) {
    ctx.save();
    ctx.globalCompositeOperation = 'destination-out';
    if (opts.eyes !== false) {
      const rx = (opts.eyeRx || 42);
      const ry = (opts.eyeRy || 20);
      for (const ex of [P.leX, P.reX]) {
        const g = ctx.createRadialGradient(ex, P.leY, ry * 0.4, ex, P.leY, rx);
        g.addColorStop(0, 'rgba(0,0,0,1)');
        g.addColorStop(0.72, 'rgba(0,0,0,0.95)');
        g.addColorStop(1, 'rgba(0,0,0,0)');
        ctx.fillStyle = g;
        ctx.beginPath(); ctx.ellipse(ex, P.leY, rx, ry, 0, 0, Math.PI * 2); ctx.fill();
      }
    }
    if (opts.mouth !== false) {
      const mx = opts.mouthRx || 62;
      const my = opts.mouthRy || 24;
      const g = ctx.createRadialGradient(P.mX, P.mY, my * 0.3, P.mX, P.mY, mx);
      g.addColorStop(0, 'rgba(0,0,0,1)');
      g.addColorStop(0.72, 'rgba(0,0,0,0.92)');
      g.addColorStop(1, 'rgba(0,0,0,0)');
      ctx.fillStyle = g;
      ctx.beginPath(); ctx.ellipse(P.mX, P.mY, mx, my, 0, 0, Math.PI * 2); ctx.fill();
    }
    ctx.restore();
  }

  function fillBaseFace(ctx, fillStyle, alpha = 0.82) {
    ctx.save();
    ctx.globalAlpha = alpha;
    ctx.fillStyle = fillStyle;
    ctx.fillRect(0, 0, S, S);
    ctx.restore();
  }

  const MESH_STYLE_META = {
    mesh_gold_statue: { metallic: 0.95, emissive: 0.05 },
    mesh_chrome_liquid: { metallic: 0.98, emissive: 0.04 },
    mesh_iron_armor: { metallic: 0.88, emissive: 0.12 },
    mesh_cyber_circuit: { metallic: 0.72, emissive: 0.45 },
    mesh_neon_tribal: { metallic: 0.15, emissive: 0.75 },
    mesh_galaxy_nebula: { metallic: 0.25, emissive: 0.42 },
    mesh_ice_queen: { metallic: 0.75, emissive: 0.22 },
    mesh_avatar_navi: { metallic: 0.22, emissive: 0.35 },
    mesh_demon_oni: { metallic: 0.38, emissive: 0.22 }
  };

  function generateProceduralMaskCanvas(maskId) {
    const c = document.createElement('canvas');
    c.width = S;
    c.height = S;
    const ctx = c.getContext('2d');
    ctx.clearRect(0, 0, S, S);

    if (maskId === 'mesh_joker') {
      fillBaseFace(ctx, '#f8fafc', 0.78);
      // Blue eye triangles
      ctx.fillStyle = '#2563eb';
      for (const [ex, by] of [[P.leX, P.lbY], [P.reX, P.rbY]]) {
        ctx.beginPath(); ctx.moveTo(ex, by - 26); ctx.lineTo(ex - 42, P.leY + 4); ctx.lineTo(ex + 42, P.leY + 4); ctx.closePath(); ctx.fill();
        ctx.beginPath(); ctx.moveTo(ex, P.leY + 62); ctx.lineTo(ex - 36, P.leY + 12); ctx.lineTo(ex + 36, P.leY + 12); ctx.closePath(); ctx.fill();
      }
      // Red arched eyebrows
      ctx.strokeStyle = '#dc2626'; ctx.lineWidth = 14; ctx.lineCap = 'round';
      ctx.beginPath(); ctx.moveTo(P.lbX - 42, P.lbY + 4); ctx.quadraticCurveTo(P.lbX, P.lbY - 26, P.lbX + 38, P.lbY + 2); ctx.stroke();
      ctx.beginPath(); ctx.moveTo(P.rbX - 38, P.rbY + 2); ctx.quadraticCurveTo(P.rbX, P.rbY - 26, P.rbX + 42, P.rbY + 4); ctx.stroke();
      // Red clown nose
      ctx.fillStyle = '#dc2626'; ctx.beginPath(); ctx.arc(P.ntX, P.ntY, 34, 0, Math.PI * 2); ctx.fill();
      // Wide Joker smile scars stretching onto cheeks
      ctx.strokeStyle = '#b91c1c'; ctx.lineWidth = 24; ctx.lineCap = 'round';
      ctx.beginPath(); ctx.moveTo(P.lcX - 18, P.mY - 24); ctx.quadraticCurveTo(P.mX, P.mY + 34, P.rcX + 18, P.mY - 24); ctx.stroke();
      punchEyeAndMouthHoles(ctx, { eyeRx: 38, eyeRy: 18, mouthRx: 56, mouthRy: 18 });
    } else if (maskId === 'mesh_skull_sugar') {
      fillBaseFace(ctx, '#f8fafc', 0.84);
      // Ornate scalloped floral dark eye sockets
      for (const ex of [P.leX, P.reX]) {
        ctx.fillStyle = '#a855f7';
        for (let k = 0; k < 12; k++) {
          const a = (k / 12) * Math.PI * 2;
          ctx.beginPath(); ctx.arc(ex + Math.cos(a) * 48, P.leY + Math.sin(a) * 34, 12, 0, Math.PI * 2); ctx.fill();
        }
        ctx.fillStyle = '#09090b';
        ctx.beginPath(); ctx.ellipse(ex, P.leY, 44, 30, 0, 0, Math.PI * 2); ctx.fill();
      }
      // Inverted black heart nose
      ctx.fillStyle = '#09090b';
      ctx.beginPath(); ctx.moveTo(P.ntX, P.ntY - 34); ctx.lineTo(P.ntX - 24, P.ntY + 14); ctx.lineTo(P.ntX, P.ntY + 4); ctx.lineTo(P.ntX + 24, P.ntY + 14); ctx.closePath(); ctx.fill();
      // Forehead marigold flower + web
      ctx.strokeStyle = '#ec4899'; ctx.lineWidth = 4;
      for (let i = -2; i <= 2; i++) {
        ctx.beginPath(); ctx.moveTo(P.fhX, P.fhY + 26); ctx.lineTo(P.fhX + i * 36, P.fhY - 14); ctx.stroke();
      }
      ctx.fillStyle = '#facc15'; ctx.beginPath(); ctx.arc(P.fhX, P.fhY + 26, 18, 0, Math.PI * 2); ctx.fill();
      // Stitched skull teeth across mouth
      ctx.strokeStyle = '#09090b'; ctx.lineWidth = 6;
      ctx.beginPath(); ctx.moveTo(P.mlX - 48, P.mY); ctx.lineTo(P.mrX + 48, P.mY); ctx.stroke();
      for (let x = P.mlX - 36; x <= P.mrX + 36; x += 22) {
        ctx.beginPath(); ctx.moveTo(x, P.mY - 22); ctx.lineTo(x, P.mY + 22); ctx.stroke();
      }
      // Cheek swirls
      ctx.strokeStyle = '#06b6d4'; ctx.lineWidth = 6;
      ctx.beginPath(); ctx.arc(P.lcX, P.lcY + 24, 24, 0, Math.PI * 1.6); ctx.stroke();
      ctx.beginPath(); ctx.arc(P.rcX, P.rcY + 24, 24, 0, Math.PI * 1.6); ctx.stroke();
      punchEyeAndMouthHoles(ctx, { eyeRx: 30, eyeRy: 15, mouthRx: 44, mouthRy: 12 });
    } else if (maskId === 'mesh_cyber_circuit') {
      // Metallic panel seams + glowing cyan/magenta cyberware traces (leaves natural skin visible between!)
      ctx.strokeStyle = 'rgba(15, 23, 42, 0.85)'; ctx.lineWidth = 5;
      // Jaw & cheek cybernetic plate lines
      ctx.beginPath();
      ctx.moveTo(P.lcX - 100, P.lcY - 20); ctx.lineTo(P.lcX + 10, P.lcY + 12); ctx.lineTo(P.mlX - 18, P.mY + 42); ctx.lineTo(P.chX - 24, P.chY - 12);
      ctx.moveTo(P.rcX + 100, P.rcY - 20); ctx.lineTo(P.rcX - 10, P.rcY + 12); ctx.lineTo(P.mrX + 18, P.mY + 42); ctx.lineTo(P.chX + 24, P.chY - 12);
      ctx.moveTo(P.nbX, P.fhY); ctx.lineTo(P.nbX, P.ntY - 18);
      ctx.stroke();
      // Glowing cyan & magenta neon traces
      ctx.strokeStyle = '#00f5d4'; ctx.shadowColor = '#00f5d4'; ctx.shadowBlur = 12; ctx.lineWidth = 4;
      for (const sgn of [-1, 1]) {
        const cx = sgn < 0 ? P.lcX : P.rcX;
        ctx.beginPath(); ctx.moveTo(cx + sgn * 80, P.leY + 24); ctx.lineTo(cx, P.lcY - 6); ctx.lineTo(cx - sgn * 28, P.lcY + 28); ctx.stroke();
        ctx.beginPath(); ctx.moveTo(cx + sgn * 45, P.lbY - 20); ctx.lineTo(cx, P.lbY - 4); ctx.lineTo(P.nbX + sgn * 18, P.nbY - 22); ctx.stroke();
        ctx.fillStyle = '#00f5d4';
        ctx.beginPath(); ctx.arc(cx, P.lcY - 6, 7, 0, Math.PI * 2); ctx.fill();
        ctx.fillStyle = '#ec4899';
        ctx.beginPath(); ctx.arc(cx - sgn * 28, P.lcY + 28, 6, 0, Math.PI * 2); ctx.fill();
      }
      // Chrome chin & temple armor accents
      ctx.shadowBlur = 0;
      ctx.fillStyle = 'rgba(148, 163, 184, 0.58)';
      ctx.beginPath(); ctx.roundRect(P.chX - 46, P.chY - 44, 92, 34, 10); ctx.fill();
      ctx.strokeStyle = '#38bdf8'; ctx.lineWidth = 3; ctx.stroke();
    } else if (maskId === 'mesh_tiger') {
      const g = ctx.createRadialGradient(P.ntX, P.ntY, 30, P.ntX, P.ntY, 260);
      g.addColorStop(0, '#fff7ed'); g.addColorStop(0.32, '#fb923c'); g.addColorStop(0.8, '#ea580c'); g.addColorStop(1, '#9a3412');
      fillBaseFace(ctx, g, 0.82);
      // White muzzle + chin
      ctx.fillStyle = 'rgba(255,255,255,0.88)';
      ctx.beginPath(); ctx.ellipse(P.mX, P.mY - 10, 92, 56, 0, 0, Math.PI * 2); ctx.fill();
      ctx.beginPath(); ctx.ellipse(P.chX, P.chY - 20, 62, 38, 0, 0, Math.PI * 2); ctx.fill();
      // Bold black tiger stripes wrapping forehead & cheeks
      ctx.fillStyle = '#09090b';
      for (let i = -1; i <= 1; i++) {
        ctx.beginPath(); ctx.moveTo(P.fhX + i * 44 - 12, P.fhY - 30); ctx.lineTo(P.fhX + i * 32, P.fhY + 58); ctx.lineTo(P.fhX + i * 44 + 12, P.fhY - 30); ctx.closePath(); ctx.fill();
      }
      for (const sgn of [-1, 1]) {
        for (let row = 0; row < 4; row++) {
          const y = P.leY + 18 + row * 44;
          ctx.beginPath();
          ctx.moveTo(sgn < 0 ? 10 : S - 10, y - 10);
          ctx.lineTo(sgn < 0 ? 155 : S - 155, y + 6);
          ctx.lineTo(sgn < 0 ? 10 : S - 10, y + 18);
          ctx.closePath(); ctx.fill();
        }
      }
      // Pink/black tiger nose
      ctx.fillStyle = '#f43f5e';
      ctx.beginPath(); ctx.moveTo(P.ntX - 32, P.ntY - 12); ctx.lineTo(P.ntX + 32, P.ntY - 12); ctx.lineTo(P.ntX, P.ntY + 22); ctx.closePath(); ctx.fill();
      punchEyeAndMouthHoles(ctx);
    } else if (maskId === 'mesh_lion') {
      const g = ctx.createRadialGradient(P.ntX, P.ntY, 30, P.ntX, P.ntY, 260);
      g.addColorStop(0, '#fef3c7'); g.addColorStop(0.45, '#f59e0b'); g.addColorStop(0.85, '#b45309'); g.addColorStop(1, '#78350f');
      fillBaseFace(ctx, g, 0.82);
      ctx.fillStyle = '#fffbeb';
      ctx.beginPath(); ctx.ellipse(P.mX - 34, P.mY - 16, 46, 36, 0, 0, Math.PI * 2); ctx.fill();
      ctx.beginPath(); ctx.ellipse(P.mX + 34, P.mY - 16, 46, 36, 0, 0, Math.PI * 2); ctx.fill();
      ctx.fillStyle = '#451a03';
      ctx.beginPath(); ctx.moveTo(P.ntX - 34, P.ntY - 14); ctx.lineTo(P.ntX + 34, P.ntY - 14); ctx.lineTo(P.ntX, P.ntY + 20); ctx.closePath(); ctx.fill();
      for (const sgn of [-1, 1]) {
        for (let k = 0; k < 6; k++) {
          ctx.beginPath(); ctx.arc(P.mX + sgn * (28 + (k % 3) * 18), P.mY - 22 + Math.floor(k / 3) * 14, 3.5, 0, Math.PI * 2); ctx.fill();
        }
      }
      punchEyeAndMouthHoles(ctx);
    } else if (maskId === 'mesh_fox') {
      // Japanese Kitsune crimson ceremonial markings on porcelain white!
      fillBaseFace(ctx, '#fff7ed', 0.65);
      ctx.fillStyle = '#dc2626';
      // Winged crimson eye swirls
      for (const sgn of [-1, 1]) {
        const ex = sgn < 0 ? P.leX : P.reX;
        ctx.beginPath();
        ctx.moveTo(ex - sgn * 36, P.leY + 6);
        ctx.quadraticCurveTo(ex + sgn * 10, P.leY - 38, ex + sgn * 72, P.leY - 34);
        ctx.quadraticCurveTo(ex + sgn * 35, P.leY + 18, ex - sgn * 36, P.leY + 6);
        ctx.fill();
        // Cheek crimson whisker bars
        ctx.fillRect(sgn < 0 ? 54 : S - 160, P.lcY + 4, 106, 12);
        ctx.fillRect(sgn < 0 ? 74 : S - 156, P.lcY + 28, 82, 10);
      }
      // Forehead Kitsune flame emblem
      ctx.beginPath(); ctx.moveTo(P.fhX, P.fhY - 24); ctx.quadraticCurveTo(P.fhX + 28, P.fhY + 24, P.fhX, P.fhY + 52); ctx.quadraticCurveTo(P.fhX - 28, P.fhY + 24, P.fhX, P.fhY - 24); ctx.fill();
      ctx.fillStyle = '#09090b'; ctx.beginPath(); ctx.ellipse(P.ntX, P.ntY, 22, 14, 0, 0, Math.PI * 2); ctx.fill();
      punchEyeAndMouthHoles(ctx, { eyeRx: 36, eyeRy: 16 });
    } else if (maskId === 'mesh_panda') {
      fillBaseFace(ctx, '#ffffff', 0.84);
      ctx.fillStyle = '#18181b';
      ctx.beginPath(); ctx.ellipse(P.leX, P.leY + 8, 56, 42, -0.22, 0, Math.PI * 2); ctx.fill();
      ctx.beginPath(); ctx.ellipse(P.reX, P.reY + 8, 56, 42, 0.22, 0, Math.PI * 2); ctx.fill();
      ctx.beginPath(); ctx.ellipse(P.ntX, P.ntY, 32, 20, 0, 0, Math.PI * 2); ctx.fill();
      ctx.fillStyle = 'rgba(244, 114, 182, 0.52)';
      ctx.beginPath(); ctx.ellipse(P.lcX, P.lcY + 18, 36, 20, 0, 0, Math.PI * 2); ctx.fill();
      ctx.beginPath(); ctx.ellipse(P.rcX, P.rcY + 18, 36, 20, 0, 0, Math.PI * 2); ctx.fill();
      punchEyeAndMouthHoles(ctx, { eyeRx: 34, eyeRy: 16 });
    } else if (maskId === 'mesh_vampire') {
      fillBaseFace(ctx, '#e2e8f0', 0.56);
      // Dark gothic smoky eyes
      for (const ex of [P.leX, P.reX]) {
        const eg = ctx.createRadialGradient(ex, P.leY, 12, ex, P.leY, 56);
        eg.addColorStop(0, 'rgba(30, 0, 20, 0.92)'); eg.addColorStop(0.6, 'rgba(88, 28, 135, 0.55)'); eg.addColorStop(1, 'rgba(0,0,0,0)');
        ctx.fillStyle = eg; ctx.beginPath(); ctx.arc(ex, P.leY, 56, 0, Math.PI * 2); ctx.fill();
      }
      // Blood trickle from right mouth corner down chin!
      ctx.fillStyle = '#991b1b';
      ctx.beginPath();
      ctx.moveTo(P.mrX - 8, P.mY + 4);
      ctx.quadraticCurveTo(P.mrX + 6, P.mY + 42, P.mrX - 4, P.mY + 78);
      ctx.arc(P.mrX - 4, P.mY + 78, 8, 0, Math.PI * 2);
      ctx.fill();
      ctx.strokeStyle = '#7f1d1d'; ctx.lineWidth = 9;
      ctx.beginPath(); ctx.moveTo(P.mlX, P.mY); ctx.quadraticCurveTo(P.mX, P.mY + 12, P.mrX, P.mY); ctx.stroke();
      punchEyeAndMouthHoles(ctx, { eyeRx: 34, eyeRy: 16, mouthRx: 46, mouthRy: 14 });
    } else if (maskId === 'mesh_zombie') {
      const g = ctx.createRadialGradient(P.ntX, P.ntY, 30, P.ntX, P.ntY, 260);
      g.addColorStop(0, '#84cc16'); g.addColorStop(0.55, '#4d7c0f'); g.addColorStop(1, '#1e293b');
      fillBaseFace(ctx, g, 0.72);
      // Dark undead hollows + forehead scar with stitches
      for (const ex of [P.leX, P.reX]) {
        ctx.fillStyle = 'rgba(24, 24, 27, 0.72)'; ctx.beginPath(); ctx.ellipse(ex, P.leY + 4, 48, 32, 0, 0, Math.PI * 2); ctx.fill();
      }
      ctx.strokeStyle = '#7f1d1d'; ctx.lineWidth = 8;
      ctx.beginPath(); ctx.moveTo(P.lbX - 24, P.fhY + 20); ctx.lineTo(P.rbX + 16, P.fhY + 46); ctx.stroke();
      ctx.strokeStyle = '#09090b'; ctx.lineWidth = 4;
      for (let i = 0; i < 6; i++) {
        const t = i / 5;
        const sx = P.lbX - 18 + t * (P.rbX - P.lbX + 26);
        const sy = P.fhY + 22 + t * 24;
        ctx.beginPath(); ctx.moveTo(sx - 4, sy - 14); ctx.lineTo(sx + 4, sy + 14); ctx.stroke();
      }
      punchEyeAndMouthHoles(ctx);
    } else if (maskId === 'mesh_demon_oni') {
      const g = ctx.createLinearGradient(0, 0, 0, S);
      g.addColorStop(0, '#7f1d1d'); g.addColorStop(0.5, '#dc2626'); g.addColorStop(1, '#450a0a');
      fillBaseFace(ctx, g, 0.8);
      // Golden Oni brow ridges + fierce dark eye warpaint + glowing molten cheek cracks
      ctx.strokeStyle = '#facc15'; ctx.lineWidth = 10; ctx.lineCap = 'round';
      ctx.beginPath(); ctx.moveTo(P.lbX - 48, P.lbY - 12); ctx.lineTo(P.nbX - 12, P.nbY - 8); ctx.stroke();
      ctx.beginPath(); ctx.moveTo(P.rbX + 48, P.rbY - 12); ctx.lineTo(P.nbX + 12, P.nbY - 8); ctx.stroke();
      ctx.strokeStyle = '#fef08a'; ctx.lineWidth = 4;
      for (const sgn of [-1, 1]) {
        const cx = sgn < 0 ? P.lcX : P.rcX;
        ctx.beginPath(); ctx.moveTo(cx + sgn * 50, P.lcY - 26); ctx.lineTo(cx, P.lcY + 6); ctx.lineTo(cx - sgn * 24, P.lcY + 34); ctx.stroke();
      }
      punchEyeAndMouthHoles(ctx);
    } else if (maskId === 'mesh_spider_hero') {
      fillBaseFace(ctx, '#dc2626', 0.9);
      // Black spiderweb radiating from exact nose bridge!
      ctx.strokeStyle = '#09090b'; ctx.lineWidth = 3.5;
      for (let i = 0; i < 16; i++) {
        const a = (i / 16) * Math.PI * 2;
        ctx.beginPath(); ctx.moveTo(P.nbX, P.nbY); ctx.lineTo(P.nbX + Math.cos(a) * 380, P.nbY + Math.sin(a) * 380); ctx.stroke();
      }
      for (let r = 46; r <= 300; r += 48) {
        ctx.beginPath(); ctx.arc(P.nbX, P.nbY, r, 0, Math.PI * 2); ctx.stroke();
      }
      // Iconic white angled hero eye lenses with thick black rims
      for (const sgn of [-1, 1]) {
        const ex = sgn < 0 ? P.leX : P.reX;
        ctx.fillStyle = '#ffffff'; ctx.strokeStyle = '#09090b'; ctx.lineWidth = 12;
        ctx.beginPath();
        ctx.moveTo(ex - sgn * 42, P.leY + 12);
        ctx.quadraticCurveTo(ex + sgn * 8, P.leY - 46, ex + sgn * 62, P.leY - 28);
        ctx.quadraticCurveTo(ex + sgn * 48, P.leY + 36, ex - sgn * 42, P.leY + 12);
        ctx.closePath(); ctx.fill(); ctx.stroke();
      }
      punchEyeAndMouthHoles(ctx, { eyes: false, mouth: true, mouthRx: 46, mouthRy: 14 });
    } else if (maskId === 'mesh_iron_armor') {
      // Crimson outer armor + brushed gold faceplate!
      fillBaseFace(ctx, '#991b1b', 0.9);
      const gg = ctx.createLinearGradient(0, 60, 0, 470);
      gg.addColorStop(0, '#fde047'); gg.addColorStop(0.5, '#eab308'); gg.addColorStop(1, '#ca8a04');
      ctx.fillStyle = gg; ctx.strokeStyle = '#451a03'; ctx.lineWidth = 6;
      ctx.beginPath();
      ctx.moveTo(140, 70); ctx.lineTo(220, 70); ctx.lineTo(240, 120); ctx.lineTo(272, 120); ctx.lineTo(292, 70); ctx.lineTo(372, 70);
      ctx.lineTo(418, 220); ctx.lineTo(390, 390); ctx.lineTo(320, 465); ctx.lineTo(192, 465); ctx.lineTo(122, 390); ctx.lineTo(94, 220);
      ctx.closePath(); ctx.fill(); ctx.stroke();
      // Glowing cyan armor eye slits
      ctx.fillStyle = '#e0f2fe'; ctx.strokeStyle = '#0284c7'; ctx.lineWidth = 6;
      ctx.fillRect(P.leX - 46, P.leY - 12, 86, 22); ctx.strokeRect(P.leX - 46, P.leY - 12, 86, 22);
      ctx.fillRect(P.reX - 40, P.reY - 12, 86, 22); ctx.strokeRect(P.reX - 40, P.reY - 12, 86, 22);
      // Jaw armor seam
      ctx.strokeStyle = '#451a03'; ctx.lineWidth = 5;
      ctx.beginPath(); ctx.moveTo(P.mlX - 24, P.mY); ctx.lineTo(P.mrX + 24, P.mY); ctx.stroke();
      punchEyeAndMouthHoles(ctx, { eyes: false, mouth: true, mouthRx: 44, mouthRy: 12 });
    } else if (maskId === 'mesh_venom') {
      // Half-face black symbiote creeping across right side + jagged white eye!
      ctx.fillStyle = '#09090b';
      ctx.beginPath();
      ctx.moveTo(S * 0.48, 0); ctx.lineTo(S, 0); ctx.lineTo(S, S); ctx.lineTo(S * 0.44, S);
      ctx.bezierCurveTo(S * 0.56, S * 0.72, S * 0.36, S * 0.52, S * 0.52, S * 0.32);
      ctx.bezierCurveTo(S * 0.4, S * 0.16, S * 0.55, S * 0.08, S * 0.48, 0);
      ctx.closePath(); ctx.fill();
      // Symbiote veins + jagged white eye
      ctx.strokeStyle = '#27272a'; ctx.lineWidth = 4;
      for (let i = 0; i < 6; i++) {
        ctx.beginPath(); ctx.moveTo(S * 0.5, 80 + i * 70); ctx.quadraticCurveTo(S * 0.4, 100 + i * 70, S * 0.34, 120 + i * 65); ctx.stroke();
      }
      ctx.fillStyle = '#ffffff';
      ctx.beginPath();
      ctx.moveTo(P.reX - 44, P.reY + 18); ctx.quadraticCurveTo(P.reX + 8, P.reY - 48, P.reX + 70, P.reY - 38);
      ctx.quadraticCurveTo(P.reX + 42, P.reY + 34, P.reX - 44, P.reY + 18); ctx.fill();
      // Jagged white fangs on right mouth half
      ctx.fillStyle = '#f8fafc';
      for (let i = 0; i < 4; i++) {
        const fx = P.mX + 8 + i * 24;
        ctx.beginPath(); ctx.moveTo(fx, P.mY - 12); ctx.lineTo(fx + 8, P.mY + 26); ctx.lineTo(fx + 16, P.mY - 12); ctx.closePath(); ctx.fill();
      }
    } else if (maskId === 'mesh_gold_statue') {
      const g = ctx.createLinearGradient(0, 0, S, S);
      g.addColorStop(0, '#fef08a'); g.addColorStop(0.35, '#eab308'); g.addColorStop(0.7, '#ca8a04'); g.addColorStop(1, '#fef08a');
      fillBaseFace(ctx, g, 0.88);
      punchEyeAndMouthHoles(ctx, { eyeRx: 32, eyeRy: 15, mouthRx: 48, mouthRy: 14 });
    } else if (maskId === 'mesh_chrome_liquid') {
      const g = ctx.createLinearGradient(0, 0, S, S);
      g.addColorStop(0, '#f8fafc'); g.addColorStop(0.3, '#94a3b8'); g.addColorStop(0.55, '#e2e8f0'); g.addColorStop(0.8, '#475569'); g.addColorStop(1, '#f1f5f9');
      fillBaseFace(ctx, g, 0.88);
      punchEyeAndMouthHoles(ctx, { eyeRx: 32, eyeRy: 15, mouthRx: 48, mouthRy: 14 });
    } else if (maskId === 'mesh_ice_queen') {
      const g = ctx.createRadialGradient(P.ntX, P.ntY, 30, P.ntX, P.ntY, 260);
      g.addColorStop(0, 'rgba(224,242,254,0.68)'); g.addColorStop(0.6, 'rgba(56,189,248,0.65)'); g.addColorStop(1, 'rgba(2,132,199,0.82)');
      fillBaseFace(ctx, g, 0.84);
      ctx.strokeStyle = '#ffffff'; ctx.lineWidth = 3.5;
      for (const sgn of [-1, 1]) {
        const cx = sgn < 0 ? P.lcX : P.rcX;
        for (let k = 0; k < 5; k++) {
          const a = (k / 5) * Math.PI * 2;
          ctx.beginPath(); ctx.moveTo(cx, P.lcY); ctx.lineTo(cx + Math.cos(a) * 58, P.lcY + Math.sin(a) * 44); ctx.stroke();
        }
      }
      punchEyeAndMouthHoles(ctx);
    } else if (maskId === 'mesh_galaxy_nebula') {
      const g = ctx.createLinearGradient(0, 0, S, S);
      g.addColorStop(0, '#1e1b4b'); g.addColorStop(0.4, '#7e22ce'); g.addColorStop(0.75, '#0284c7'); g.addColorStop(1, '#312e81');
      fillBaseFace(ctx, g, 0.78);
      // Twinkling starfield & constellations
      for (let i = 0; i < 85; i++) {
        const sx = ((i * 97) % 480) + 16;
        const sy = ((i * 173) % 460) + 26;
        ctx.fillStyle = i % 3 === 0 ? '#38bdf8' : i % 3 === 1 ? '#f472b6' : '#ffffff';
        ctx.beginPath(); ctx.arc(sx, sy, (i % 4 === 0) ? 3.5 : 1.8, 0, Math.PI * 2); ctx.fill();
      }
      punchEyeAndMouthHoles(ctx);
    } else if (maskId === 'mesh_neon_tribal') {
      // Glowing UV Rave Tribal lines directly over natural skin!
      ctx.lineCap = 'round'; ctx.lineWidth = 9;
      ctx.strokeStyle = '#00f5d4'; ctx.shadowColor = '#00f5d4'; ctx.shadowBlur = 14;
      for (const sgn of [-1, 1]) {
        const cx = sgn < 0 ? P.lcX : P.rcX;
        ctx.beginPath(); ctx.moveTo(cx + sgn * 84, P.lcY - 22); ctx.quadraticCurveTo(cx, P.lcY - 6, cx - sgn * 34, P.lcY + 26); ctx.stroke();
        ctx.beginPath(); ctx.moveTo(cx + sgn * 64, P.lcY + 22); ctx.quadraticCurveTo(cx, P.lcY + 38, cx - sgn * 26, P.lcY + 58); ctx.stroke();
      }
      ctx.strokeStyle = '#f43f5e'; ctx.shadowColor = '#f43f5e';
      ctx.beginPath(); ctx.moveTo(P.fhX - 75, P.fhY + 24); ctx.lineTo(P.fhX, P.fhY - 12); ctx.lineTo(P.fhX + 75, P.fhY + 24); ctx.stroke();
      ctx.strokeStyle = '#a855f7'; ctx.shadowColor = '#a855f7';
      ctx.beginPath(); ctx.moveTo(P.nbX, P.nbY - 20); ctx.lineTo(P.ntX, P.ntY + 8); ctx.stroke();
    } else if (maskId === 'mesh_camo_tactical') {
      const blobs = [
        ['#14532d', 120, 180, 110, 45], ['#09090b', 380, 190, 115, 42], ['#365314', 260, 290, 130, 52],
        ['#14532d', 140, 340, 100, 48], ['#09090b', 370, 355, 105, 44], ['#3f6212', 256, 120, 120, 44]
      ];
      ctx.globalAlpha = 0.72;
      blobs.forEach(([col, x, y, rx, ry]) => {
        ctx.fillStyle = col; ctx.beginPath(); ctx.ellipse(x, y, rx, ry, 0.25, 0, Math.PI * 2); ctx.fill();
      });
      ctx.globalAlpha = 1;
      punchEyeAndMouthHoles(ctx);
    } else if (maskId === 'mesh_viking_war') {
      // Bold charcoal war band across both eyes + blood-red Nordic cheek runes!
      ctx.fillStyle = 'rgba(15, 23, 42, 0.84)';
      ctx.fillRect(20, P.leY - 40, S - 40, 82);
      ctx.strokeStyle = '#dc2626'; ctx.lineWidth = 8; ctx.lineCap = 'round';
      for (const cx of [P.lcX, P.rcX]) {
        ctx.beginPath(); ctx.moveTo(cx, P.lcY + 6); ctx.lineTo(cx, P.lcY + 72);
        ctx.moveTo(cx - 22, P.lcY + 28); ctx.lineTo(cx, P.lcY + 8); ctx.lineTo(cx + 22, P.lcY + 28); ctx.stroke();
      }
      ctx.strokeStyle = '#f8fafc'; ctx.lineWidth = 6;
      ctx.beginPath(); ctx.moveTo(P.fhX, P.fhY - 12); ctx.lineTo(P.fhX, P.fhY + 54);
      ctx.moveTo(P.fhX - 24, P.fhY + 12); ctx.lineTo(P.fhX + 24, P.fhY + 38); ctx.stroke();
      punchEyeAndMouthHoles(ctx, { eyeRx: 34, eyeRy: 16, mouth: false });
    } else if (maskId === 'mesh_football_de') {
      // Crisp Schwarz-Rot-Gold flags wrapping both cheekbones!
      for (const cx of [P.lcX, P.rcX]) {
        const fw = 92, fh = 54;
        ctx.save(); ctx.translate(cx, P.lcY + 6);
        ctx.fillStyle = '#09090b'; ctx.fillRect(-fw / 2, -fh / 2, fw, fh / 3);
        ctx.fillStyle = '#dc2626'; ctx.fillRect(-fw / 2, -fh / 6, fw, fh / 3);
        ctx.fillStyle = '#facc15'; ctx.fillRect(-fw / 2, fh / 6, fw, fh / 3);
        ctx.restore();
      }
    } else if (maskId === 'mesh_rainbow_pride') {
      const cols = ['#ef4444', '#f97316', '#facc15', '#22c55e', '#3b82f6', '#a855f7'];
      for (const cx of [P.lcX, P.rcX]) {
        const fw = 96, bh = 9;
        cols.forEach((col, i) => {
          ctx.fillStyle = col;
          ctx.fillRect(cx - fw / 2, P.lcY - 22 + i * bh, fw, bh);
        });
      }
    } else if (maskId === 'mesh_anime_kawaii') {
      // Soft pink cheek blush + anime cross-hatch lines + cute kawaii bandage across nose bridge!
      for (const cx of [P.lcX, P.rcX]) {
        const g = ctx.createRadialGradient(cx, P.lcY, 6, cx, P.lcY, 64);
        g.addColorStop(0, 'rgba(244, 114, 182, 0.72)'); g.addColorStop(1, 'rgba(244, 114, 182, 0)');
        ctx.fillStyle = g; ctx.beginPath(); ctx.ellipse(cx, P.lcY, 64, 34, 0, 0, Math.PI * 2); ctx.fill();
        ctx.strokeStyle = 'rgba(225, 29, 72, 0.75)'; ctx.lineWidth = 4;
        for (let i = -1; i <= 1; i++) {
          ctx.beginPath(); ctx.moveTo(cx + i * 18 - 8, P.lcY + 12); ctx.lineTo(cx + i * 18 + 8, P.lcY - 12); ctx.stroke();
        }
      }
      // Cute pastel bandage right across nose bridge!
      ctx.save(); ctx.translate(P.nbX, P.nbY + 34); ctx.rotate(-0.08);
      ctx.fillStyle = '#fde68a'; ctx.strokeStyle = '#d97706'; ctx.lineWidth = 3;
      ctx.beginPath(); ctx.roundRect(-64, -18, 128, 36, 14); ctx.fill(); ctx.stroke();
      ctx.fillStyle = '#fef9c3'; ctx.fillRect(-24, -14, 48, 28);
      ctx.restore();
    } else if (maskId === 'mesh_freckles_sun') {
      // Natural warm peach blush + scattered sun freckles across nose & cheekbones
      for (const cx of [P.lcX, P.rcX]) {
        const g = ctx.createRadialGradient(cx, P.lcY - 8, 8, cx, P.lcY - 8, 66);
        g.addColorStop(0, 'rgba(251, 146, 60, 0.34)'); g.addColorStop(1, 'rgba(251, 146, 60, 0)');
        ctx.fillStyle = g; ctx.beginPath(); ctx.ellipse(cx, P.lcY - 8, 66, 36, 0, 0, Math.PI * 2); ctx.fill();
      }
      ctx.fillStyle = 'rgba(120, 53, 15, 0.58)';
      for (let i = 0; i < 46; i++) {
        const fx = 110 + ((i * 73) % 292);
        const fy = 228 + ((i * 41) % 68);
        ctx.beginPath(); ctx.arc(fx, fy, (i % 3 === 0) ? 3.2 : 2.1, 0, Math.PI * 2); ctx.fill();
      }
    } else if (maskId === 'mesh_goth_glam') {
      // Sharp winged black eyeliner + tiny black hearts under eyes + dark plum lips
      ctx.strokeStyle = '#09090b'; ctx.lineWidth = 8; ctx.lineCap = 'round';
      ctx.beginPath(); ctx.moveTo(P.leX + 34, P.leY - 6); ctx.quadraticCurveTo(P.leX, P.leY - 24, P.leX - 58, P.leY - 18); ctx.stroke();
      ctx.beginPath(); ctx.moveTo(P.reX - 34, P.reY - 6); ctx.quadraticCurveTo(P.reX, P.reY - 24, P.reX + 58, P.reY - 18); ctx.stroke();
      ctx.fillStyle = '#09090b'; ctx.font = '28px sans-serif'; ctx.textAlign = 'center';
      ctx.fillText('🖤', P.leX - 10, P.leY + 56); ctx.fillText('🖤', P.reX + 10, P.reY + 56);
      ctx.fillStyle = 'rgba(76, 5, 25, 0.72)';
      ctx.beginPath(); ctx.ellipse(P.mX, P.mY, 58, 22, 0, 0, Math.PI * 2); ctx.fill();
      punchEyeAndMouthHoles(ctx, { eyeRx: 34, eyeRy: 15, mouthRx: 38, mouthRy: 9 });
    } else if (maskId === 'mesh_pirate_scar') {
      // Leather eyepatch over left eye + strap + battle scar over right cheek!
      ctx.strokeStyle = '#18181b'; ctx.lineWidth = 14;
      ctx.beginPath(); ctx.moveTo(0, P.leY - 56); ctx.lineTo(S, P.reY - 82); ctx.stroke();
      ctx.fillStyle = '#18181b'; ctx.strokeStyle = '#52525b'; ctx.lineWidth = 4;
      ctx.beginPath(); ctx.ellipse(P.leX, P.leY + 4, 54, 42, -0.08, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
      ctx.strokeStyle = '#b91c1c'; ctx.lineWidth = 7; ctx.lineCap = 'round';
      ctx.beginPath(); ctx.moveTo(P.reX - 18, P.reY - 46); ctx.lineTo(P.rcX + 20, P.rcY + 46); ctx.stroke();
      ctx.strokeStyle = '#fca5a5'; ctx.lineWidth = 2.5;
      for (let i = 0; i < 5; i++) {
        const t = i / 4;
        const sx = P.reX - 12 + t * 50, sy = P.reY - 34 + t * 110;
        ctx.beginPath(); ctx.moveTo(sx - 10, sy + 4); ctx.lineTo(sx + 10, sy - 4); ctx.stroke();
      }
    } else if (maskId === 'mesh_mime') {
      fillBaseFace(ctx, '#ffffff', 0.85);
      ctx.strokeStyle = '#09090b'; ctx.lineWidth = 7;
      ctx.beginPath(); ctx.arc(P.lbX, P.lbY + 10, 36, Math.PI * 1.15, Math.PI * 1.85); ctx.stroke();
      ctx.beginPath(); ctx.arc(P.rbX, P.rbY + 10, 36, Math.PI * 1.15, Math.PI * 1.85); ctx.stroke();
      ctx.fillStyle = '#09090b';
      ctx.beginPath(); ctx.moveTo(P.leX, P.leY + 26); ctx.lineTo(P.leX - 9, P.leY + 54); ctx.arc(P.leX, P.leY + 54, 9, Math.PI, 0, true); ctx.closePath(); ctx.fill();
      ctx.fillStyle = '#dc2626'; ctx.beginPath(); ctx.ellipse(P.mX, P.mY, 50, 22, 0, 0, Math.PI * 2); ctx.fill();
      punchEyeAndMouthHoles(ctx, { eyeRx: 34, eyeRy: 16, mouthRx: 34, mouthRy: 9 });
    } else if (maskId === 'mesh_avatar_navi') {
      const g = ctx.createLinearGradient(0, 0, 0, S);
      g.addColorStop(0, '#0284c7'); g.addColorStop(0.5, '#0ea5e9'); g.addColorStop(1, '#0369a1');
      fillBaseFace(ctx, g, 0.72);
      // Darker Na'vi stripes + glowing bioluminescent cheek/nose dots
      ctx.fillStyle = 'rgba(12, 74, 110, 0.52)';
      for (let i = 0; i < 4; i++) {
        ctx.fillRect(20, 120 + i * 85, 130, 16);
        ctx.fillRect(S - 150, 120 + i * 85, 130, 16);
      }
      ctx.fillStyle = '#e0f2fe'; ctx.shadowColor = '#7dd3fc'; ctx.shadowBlur = 10;
      const dots = [[P.nbX, P.nbY + 14], [P.nbX, P.nbY + 42], [P.lcX - 18, P.lcY - 6], [P.lcX + 12, P.lcY + 12], [P.lcX - 8, P.lcY + 28], [P.rcX + 18, P.rcY - 6], [P.rcX - 12, P.rcY + 12], [P.rcX + 8, P.rcY + 28]];
      dots.forEach(([dx, dy]) => { ctx.beginPath(); ctx.arc(dx, dy, 5.5, 0, Math.PI * 2); ctx.fill(); });
      punchEyeAndMouthHoles(ctx);
    } else if (maskId === 'mesh_hulk_rage') {
      const g = ctx.createRadialGradient(P.ntX, P.ntY, 30, P.ntX, P.ntY, 260);
      g.addColorStop(0, '#4ade80'); g.addColorStop(0.6, '#16a34a'); g.addColorStop(1, '#14532d');
      fillBaseFace(ctx, g, 0.76);
      ctx.strokeStyle = '#052e16'; ctx.lineWidth = 6;
      ctx.beginPath(); ctx.moveTo(P.nbX - 18, P.nbY - 46); ctx.lineTo(P.nbX - 10, P.nbY - 8);
      ctx.moveTo(P.nbX + 18, P.nbY - 46); ctx.lineTo(P.nbX + 10, P.nbY - 8); ctx.stroke();
      punchEyeAndMouthHoles(ctx);
    } else if (maskId === 'mesh_mummy') {
      fillBaseFace(ctx, '#e7e5e4', 0.88);
      ctx.strokeStyle = '#78716c'; ctx.lineWidth = 5;
      for (let y = 40; y < S; y += 36) {
        ctx.fillStyle = (y % 72 === 0) ? 'rgba(214, 211, 209, 0.85)' : 'rgba(245, 245, 244, 0.85)';
        ctx.beginPath(); ctx.moveTo(0, y); ctx.lineTo(S, y + ((y % 72 === 0) ? 16 : -14)); ctx.lineTo(S, y + 32); ctx.lineTo(0, y + 26); ctx.closePath(); ctx.fill(); ctx.stroke();
      }
      punchEyeAndMouthHoles(ctx, { eyeRx: 44, eyeRy: 22, mouthRx: 48, mouthRy: 14 });
    } else if (maskId === 'mesh_corpse_bride') {
      const g = ctx.createRadialGradient(P.ntX, P.ntY, 25, P.ntX, P.ntY, 260);
      g.addColorStop(0, '#dbeafe'); g.addColorStop(0.65, '#93c5fd'); g.addColorStop(1, '#1e3a8a');
      fillBaseFace(ctx, g, 0.76);
      ctx.fillStyle = 'rgba(30, 58, 138, 0.55)';
      ctx.beginPath(); ctx.ellipse(P.leX, P.leY + 4, 48, 30, 0, 0, Math.PI * 2); ctx.fill();
      ctx.beginPath(); ctx.ellipse(P.reX, P.reY + 4, 48, 30, 0, 0, Math.PI * 2); ctx.fill();
      ctx.strokeStyle = '#1e293b'; ctx.lineWidth = 4;
      for (let x = P.mlX; x <= P.mrX; x += 20) {
        ctx.beginPath(); ctx.moveTo(x, P.mY - 12); ctx.lineTo(x, P.mY + 12); ctx.stroke();
      }
      punchEyeAndMouthHoles(ctx, { eyeRx: 34, eyeRy: 16, mouthRx: 42, mouthRy: 12 });
    } else if (maskId === 'mesh_pixel_mosaic') {
      const pal = ['#ef4444', '#f97316', '#facc15', '#22c55e', '#38bdf8', '#a855f7', '#ec4899'];
      const cell = 24;
      for (let y = 0; y < S; y += cell) {
        for (let x = 0; x < S; x += cell) {
          ctx.fillStyle = pal[((x / cell) * 3 + (y / cell) * 5) % pal.length];
          ctx.globalAlpha = 0.62;
          ctx.fillRect(x + 1, y + 1, cell - 2, cell - 2);
        }
      }
      ctx.globalAlpha = 1;
      punchEyeAndMouthHoles(ctx);
    }

    return c;
  }

  function createMeshEngine() {
    const topo = root.StreamPulseFaceTopology;
    if (!topo || !topo.UVS || !topo.TRIANGLES) return null;

    const glCanvas = document.createElement('canvas');
    glCanvas.width = 640;
    glCanvas.height = 360;
    const gl = glCanvas.getContext('webgl2', { preserveDrawingBuffer: false, antialias: true, alpha: true, premultipliedAlpha: false });
    if (!gl) return null;

    function compile(type, src) {
      const sh = gl.createShader(type);
      gl.shaderSource(sh, src);
      gl.compileShader(sh);
      if (!gl.getShaderParameter(sh, gl.COMPILE_STATUS)) {
        console.warn('[FaceMeshGL] Shader error:', gl.getShaderInfoLog(sh));
        gl.deleteShader(sh);
        return null;
      }
      return sh;
    }

    const vs = compile(gl.VERTEX_SHADER, VERT_SRC);
    const fs = compile(gl.FRAGMENT_SHADER, FRAG_SRC);
    if (!vs || !fs) return null;

    const prog = gl.createProgram();
    gl.attachShader(prog, vs);
    gl.attachShader(prog, fs);
    gl.linkProgram(prog);
    if (!gl.getProgramParameter(prog, gl.LINK_STATUS)) {
      console.warn('[FaceMeshGL] Link error:', gl.getProgramInfoLog(prog));
      return null;
    }

    const cleanMesh = buildCleanMeshTopology(topo);
    const tris = cleanMesh.triangles;

    const vao = gl.createVertexArray();
    gl.bindVertexArray(vao);

    const posBuf = gl.createBuffer();
    const posData = new Float32Array(468 * 3);
    gl.bindBuffer(gl.ARRAY_BUFFER, posBuf);
    gl.bufferData(gl.ARRAY_BUFFER, posData.byteLength, gl.DYNAMIC_DRAW);
    gl.enableVertexAttribArray(0);
    gl.vertexAttribPointer(0, 3, gl.FLOAT, false, 0, 0);

    const uvBuf = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, uvBuf);
    gl.bufferData(gl.ARRAY_BUFFER, topo.UVS, gl.STATIC_DRAW);
    gl.enableVertexAttribArray(1);
    gl.vertexAttribPointer(1, 2, gl.FLOAT, false, 0, 0);

    const normBuf = gl.createBuffer();
    const normData = new Float32Array(468 * 3);
    gl.bindBuffer(gl.ARRAY_BUFFER, normBuf);
    gl.bufferData(gl.ARRAY_BUFFER, normData.byteLength, gl.DYNAMIC_DRAW);
    gl.enableVertexAttribArray(2);
    gl.vertexAttribPointer(2, 3, gl.FLOAT, false, 0, 0);

    const alphaBuf = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, alphaBuf);
    gl.bufferData(gl.ARRAY_BUFFER, cleanMesh.edgeAlpha, gl.STATIC_DRAW);
    gl.enableVertexAttribArray(3);
    gl.vertexAttribPointer(3, 1, gl.FLOAT, false, 0, 0);

    const idxBuf = gl.createBuffer();
    gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, idxBuf);
    gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, tris, gl.STATIC_DRAW);
    gl.bindVertexArray(null);

    const videoTex = gl.createTexture();
    gl.bindTexture(gl.TEXTURE_2D, videoTex);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);

    const locs = {
      uTex: gl.getUniformLocation(prog, 'uTex'),
      uVideoTex: gl.getUniformLocation(prog, 'uVideoTex'),
      uHasVideo: gl.getUniformLocation(prog, 'uHasVideo'),
      uMirrorVideo: gl.getUniformLocation(prog, 'uMirrorVideo'),
      uCropOffset: gl.getUniformLocation(prog, 'uCropOffset'),
      uCropScale: gl.getUniformLocation(prog, 'uCropScale'),
      uOpacity: gl.getUniformLocation(prog, 'uOpacity'),
      uMetallic: gl.getUniformLocation(prog, 'uMetallic'),
      uEmissive: gl.getUniformLocation(prog, 'uEmissive'),
      uTime: gl.getUniformLocation(prog, 'uTime')
    };

    const texCache = new Map();

    function getOrCreateTexture(maskId, customImg = null) {
      if (maskId === 'mesh_custom' && customImg) {
        let entry = texCache.get('mesh_custom');
        if (!entry || entry.srcRef !== customImg) {
          const tex = entry ? entry.tex : gl.createTexture();
          gl.bindTexture(gl.TEXTURE_2D, tex);
          gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
          gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
          gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
          gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
          gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, customImg);
          entry = { tex, srcRef: customImg };
          texCache.set('mesh_custom', entry);
        }
        return entry.tex;
      }

      if (texCache.has(maskId)) return texCache.get(maskId).tex;
      const canvas = generateProceduralMaskCanvas(maskId);
      const tex = gl.createTexture();
      gl.bindTexture(gl.TEXTURE_2D, tex);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, canvas);
      texCache.set(maskId, { tex });
      return tex;
    }

    return {
      canvas: glCanvas,
      renderMesh(landmarks468, w, h, opts = {}) {
        if (!landmarks468 || landmarks468.length < 468 * 3) return false;
        const maskId = opts.maskId || 'mesh_joker';
        const tex = getOrCreateTexture(maskId, opts.customImage || null);
        if (!tex) return false;

        if (glCanvas.width !== w || glCanvas.height !== h) {
          glCanvas.width = w;
          glCanvas.height = h;
        }

        const cropX = Number(opts.cropX ?? 0);
        const cropY = Number(opts.cropY ?? 0);
        const cropW = Math.max(0.001, Number(opts.cropW ?? 1));
        const cropH = Math.max(0.001, Number(opts.cropH ?? 1));
        const offYNorm = (Number(opts.offsetY || 0) * 0.004);
        const scaleMul = Math.max(0.6, Math.min(1.5, Number(opts.scale || 100) / 100));

        // Center of face in canvas space for optional scale slider adjustment
        const cx = ((landmarks468[1 * 3] - cropX) / cropW);
        const cy = ((landmarks468[1 * 3 + 1] - cropY) / cropH) + offYNorm;

        for (let i = 0; i < 468; i++) {
          const j = i * 3;
          let sx = ((landmarks468[j] - cropX) / cropW);
          let sy = ((landmarks468[j + 1] - cropY) / cropH) + offYNorm;
          if (scaleMul !== 1.0) {
            sx = cx + (sx - cx) * scaleMul;
            sy = cy + (sy - cy) * scaleMul;
          }
          posData[j] = sx * 2.0 - 1.0;
          posData[j + 1] = 1.0 - sy * 2.0;
          posData[j + 2] = landmarks468[j + 2];
        }

        // Compute smooth area-weighted per-vertex 3D normals in aspect-corrected space!
        const aspect = w / Math.max(1, h);
        normData.fill(0);
        for (let t = 0; t < tris.length; t += 3) {
          const ia = tris[t] * 3, ib = tris[t + 1] * 3, ic = tris[t + 2] * 3;
          const ax = posData[ia] * aspect, ay = posData[ia + 1], az = posData[ia + 2];
          const abx = posData[ib] * aspect - ax, aby = posData[ib + 1] - ay, abz = posData[ib + 2] - az;
          const acx = posData[ic] * aspect - ax, acy = posData[ic + 1] - ay, acz = posData[ic + 2] - az;
          let nx = aby * acz - abz * acy;
          let ny = abz * acx - abx * acz;
          let nz = abx * acy - aby * acx;
          if (nz < 0) { nx = -nx; ny = -ny; nz = -nz; }
          normData[ia] += nx; normData[ia + 1] += ny; normData[ia + 2] += nz;
          normData[ib] += nx; normData[ib + 1] += ny; normData[ib + 2] += nz;
          normData[ic] += nx; normData[ic + 1] += ny; normData[ic + 2] += nz;
        }
        for (let i = 0; i < 468; i++) {
          const j = i * 3;
          const len = Math.hypot(normData[j], normData[j + 1], normData[j + 2]) || 1;
          normData[j] /= len; normData[j + 1] /= len; normData[j + 2] /= len;
        }

        gl.viewport(0, 0, w, h);
        gl.clearColor(0, 0, 0, 0);
        gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
        gl.enable(gl.DEPTH_TEST);
        gl.disable(gl.CULL_FACE);

        gl.useProgram(prog);
        gl.bindVertexArray(vao);
        gl.bindBuffer(gl.ARRAY_BUFFER, posBuf);
        gl.bufferSubData(gl.ARRAY_BUFFER, 0, posData);
        gl.bindBuffer(gl.ARRAY_BUFFER, normBuf);
        gl.bufferSubData(gl.ARRAY_BUFFER, 0, normData);

        gl.activeTexture(gl.TEXTURE0);
        gl.bindTexture(gl.TEXTURE_2D, tex);
        gl.uniform1i(locs.uTex, 0);

        let hasVid = 0;
        const vidSrc = opts.videoSource;
        if (vidSrc && (vidSrc.videoWidth > 0 || vidSrc.width > 0)) {
          try {
            gl.activeTexture(gl.TEXTURE1);
            gl.bindTexture(gl.TEXTURE_2D, videoTex);
            gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, vidSrc);
            gl.uniform1i(locs.uVideoTex, 1);
            hasVid = 1;
          } catch (_) {}
        }
        gl.uniform1f(locs.uHasVideo, hasVid);
        gl.uniform1f(locs.uMirrorVideo, opts.mirror !== false ? 1.0 : 0.0);
        gl.uniform2f(locs.uCropOffset, cropX, cropY);
        gl.uniform2f(locs.uCropScale, cropW, cropH);

        const meta = MESH_STYLE_META[maskId] || { metallic: 0.12, emissive: 0.0 };
        gl.uniform1f(locs.uOpacity, Number(opts.opacity ?? 0.92));
        gl.uniform1f(locs.uMetallic, meta.metallic);
        gl.uniform1f(locs.uEmissive, meta.emissive);
        gl.uniform1f(locs.uTime, Number(opts.time || 0));

        // Depth-only prepass prevents dark double-blended overlap halos when turning head sideways!
        gl.disable(gl.BLEND);
        gl.depthMask(true);
        gl.depthFunc(gl.LESS);
        gl.colorMask(false, false, false, false);
        gl.drawElements(gl.TRIANGLES, tris.length, gl.UNSIGNED_SHORT, 0);

        // Final shaded color pass at exact nearest surface depth
        gl.colorMask(true, true, true, true);
        gl.depthMask(false);
        gl.depthFunc(gl.LEQUAL);
        gl.enable(gl.BLEND);
        gl.blendFuncSeparate(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA, gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
        gl.drawElements(gl.TRIANGLES, tris.length, gl.UNSIGNED_SHORT, 0);
        gl.depthMask(true);
        gl.bindVertexArray(null);
        return true;
      }
    };
  }

  const api = { createMeshEngine, generateProceduralMaskCanvas };
  root.StreamPulseFaceMeshGL = api;
  if (typeof module !== 'undefined' && module.exports) {
    module.exports = api;
  }
})(typeof window !== 'undefined' ? window : globalThis);
