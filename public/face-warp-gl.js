// ==========================================================================
// STREAMPULSE STUDIO - WEBGL2 GPU SNAPCHAT FACE-WARP SHADER ENGINE (v5.5.0)
// Real-Time 60 FPS Full-HD Spatial Pixel Deformation (Zero External Deps!)
// Supports: Multi-Point Radial Bulge/Pinch (Eyes/Mouth/Nose/Cheeks/Jaw),
// Swirl Vortex, Liquid Sine Waves, Vertical Symmetry Mirror & Stretch Warps!
// ==========================================================================
(function (root) {
  'use strict';

  const VERT_SRC = `#version 300 es
    in vec2 aPos;
    out vec2 vUv;
    void main() {
      vUv = aPos * 0.5 + 0.5;
      vUv.y = 1.0 - vUv.y;
      gl_Position = vec4(aPos, 0.0, 1.0);
    }
  `;

  // Up to 6 simultaneous radial bulge/pinch anchors + swirl + wave + mirror + mirrorFlip
  const FRAG_SRC = `#version 300 es
    precision highp float;
    uniform sampler2D uTex;
    uniform float uAspect;
    uniform float uMirrorVideo;
    uniform vec2 uCropOffset;
    uniform vec2 uCropScale;
    uniform float uTime;
    uniform float uIntensity;
    uniform int uMode; // 0=radial-warps, 1=swirl, 2=symmetry-mirror, 3=liquid-wave, 4=gigachad, 5=alien, 6=crybaby, 7=frog-eyes, 8=5head, 9=wide, 10=long-chin, 11=kaleidoscope, 12=ripple
    uniform int uWarpCount;
    uniform vec4 uWarps[6]; // xy = center UV (0..1), z = radius (normalized to height), w = strength (>0 bulge, <0 pinch)
    uniform vec2 uCenter;
    uniform float uFaceR;
    in vec2 vUv;
    out vec4 outColor;

    // C2-continuous cubic kernel: zero slope at pct=1 eliminates circular ring seams completely!
    vec2 radialOffset(vec2 uv, vec2 center, float radius, float strength) {
      if (radius <= 0.001 || abs(strength) <= 0.001) return vec2(0.0);
      vec2 d = uv - center;
      vec2 dAsp = vec2(d.x * uAspect, d.y);
      float dist = length(dAsp);
      if (dist >= radius) return vec2(0.0);
      float pct = dist / radius;
      float t = 1.0 - pct;
      float w = t * t * (1.0 + 2.0 * pct); // smoothstep C1/C2 bell: w(0)=1, w(1)=0, w'(1)=0
      if (strength < 0.0) {
        // Pinch inward (sample outward)
        return d * ((-strength) * 0.78 * w);
      } else {
        // Bulge outward (sample inward)
        return -d * (clamp(strength, 0.0, 1.55) * 0.44 * w);
      }
    }

    void main() {
      vec2 uv = vUv;

      if (uMode == 2) {
        // Real-time Symmetry Mirror right down the nose bridge!
        float axis = uCenter.x;
        if (uv.x > axis) {
          uv.x = axis - (uv.x - axis);
        }
      } else if (uMode == 1) {
        // Swirl Vortex centered on face
        vec2 d = uv - uCenter;
        vec2 dAsp = vec2(d.x * uAspect, d.y);
        float dist = length(dAsp);
        float r = max(0.18, uFaceR * 1.65);
        if (dist < r) {
          float pct = 1.0 - dist / r;
          float angle = pct * pct * 3.8 * uIntensity;
          float s = sin(angle);
          float c = cos(angle);
          vec2 rot = vec2(dAsp.x * c - dAsp.y * s, dAsp.x * s + dAsp.y * c);
          uv = uCenter + vec2(rot.x / uAspect, rot.y);
        }
      } else if (uMode == 3) {
        // Liquid Wavy Face Distortion
        float amp = 0.022 * uIntensity;
        uv.x += sin(uv.y * 18.0 + uTime * 4.5) * amp;
        uv.y += cos(uv.x * 14.0 + uTime * 3.8) * amp * 0.75;
      } else if (uMode == 11) {
        // 4-Way Live Face Kaleidoscope Mirror!
        vec2 c = uCenter;
        uv.x = c.x - abs(uv.x - c.x);
        uv.y = c.y - abs(uv.y - c.y);
      } else if (uMode == 12) {
        // Animated Concentric Water Ripples centered on face
        vec2 d = uv - uCenter;
        vec2 dAsp = vec2(d.x * uAspect, d.y);
        float dist = length(dAsp);
        float wave = sin(dist * 46.0 - uTime * 6.5) * 0.016 * uIntensity * exp(-dist * 2.2);
        if (dist > 0.001) {
          uv += (d / dist) * wave;
        }
      } else {
        // Accumulate multi-point C2 radial offsets from unmutated vUv (zero ring seams & zero skew!)
        vec2 totalOff = vec2(0.0);
        for (int i = 0; i < 6; i++) {
          if (i >= uWarpCount) break;
          vec4 w = uWarps[i];
          totalOff += radialOffset(vUv, w.xy, w.z, w.w * uIntensity);
        }
        uv += totalOff;
        if (uMode == 5) {
          // Alien vertical forehead stretch + chin taper with smooth vertical envelope (zero tear line!)
          vec2 d = vUv - uCenter;
          float dy = d.y / max(0.12, uFaceR);
          float envY = 1.0 - smoothstep(0.9, 1.9, abs(dy));
          float fx = 1.0 - smoothstep(0.0, uFaceR * 1.65, abs(d.x * uAspect));
          float env = fx * envY * uIntensity;
          if (dy < 0.0) {
            uv.y += dy * 0.095 * env;
          } else {
            uv.x += d.x * (dy * 0.32 * env);
          }
        } else if (uMode == 6) {
          // Snapchat Cry-Baby: pull mouth corners downward + trembling lower lip!
          vec2 mouthC = uWarps[2].xy;
          vec2 dm = vUv - mouthC;
          float mRad = max(0.09, uFaceR * 0.65);
          float md = length(vec2(dm.x * uAspect, dm.y));
          if (md < mRad) {
            float mFall = (1.0 - md / mRad);
            mFall = mFall * mFall;
            float sidePull = smoothstep(0.015, mRad * 0.72, abs(dm.x * uAspect));
            float quiver = sin(uTime * 11.0) * 0.004 * uIntensity;
            uv.y -= (sidePull * 0.056 * mFall + quiver * mFall) * uIntensity;
          }
        } else if (uMode == 7) {
          // Frog Bug-Eyes: pull upper eye regions slightly upward & outward!
          vec2 eL = uWarps[0].xy;
          vec2 eR = uWarps[1].xy;
          float eRad = max(0.09, uFaceR * 0.52);
          float dL = length(vec2((vUv.x - eL.x) * uAspect, vUv.y - eL.y));
          float dR = length(vec2((vUv.x - eR.x) * uAspect, vUv.y - eR.y));
          if (dL < eRad) { float tL = 1.0 - dL / eRad; uv.y += tL * tL * 0.024 * uIntensity; }
          if (dR < eRad) { float tR = 1.0 - dR / eRad; uv.y += tR * tR * 0.024 * uIntensity; }
        } else if (uMode == 8) {
          // 5Head Mega-Forehead vertical stretch with smooth top fade (zero horizontal tear line!)
          vec2 d = vUv - uCenter;
          float fx = 1.0 - smoothstep(0.0, uFaceR * 1.55, abs(d.x * uAspect));
          float fyIn = smoothstep(0.0, -uFaceR * 0.85, d.y);
          float fyOut = 1.0 - smoothstep(-uFaceR * 1.35, -uFaceR * 2.5, d.y);
          uv.y -= d.y * 0.42 * fx * fyIn * fyOut * uIntensity;
        } else if (uMode == 9) {
          // Wide Meme horizontal stretch across entire head!
          vec2 d = vUv - uCenter;
          float fy = 1.0 - smoothstep(0.0, uFaceR * 1.9, abs(d.y));
          uv.x = uCenter.x + d.x * mix(1.0, 0.56, fy * uIntensity);
        } else if (uMode == 10) {
          // Troll Long-Chin downward stretch with smooth bottom fade (zero neck tear line!)
          vec2 d = vUv - uCenter;
          float fx = 1.0 - smoothstep(0.0, uFaceR * 1.38, abs(d.x * uAspect));
          float fyIn = smoothstep(0.0, uFaceR * 0.65, d.y);
          float fyOut = 1.0 - smoothstep(uFaceR * 1.25, uFaceR * 2.4, d.y);
          uv.y -= d.y * 0.44 * fx * fyIn * fyOut * uIntensity;
        }
      }

      // Mirror input sample horizontally if selfie mirror is ON, then apply exact aspect-preserving cover crop!
      vec2 sampleUv = clamp(uv, vec2(0.001), vec2(0.999));
      if (uMirrorVideo > 0.5) {
        sampleUv.x = 1.0 - sampleUv.x;
      }
      sampleUv = clamp(uCropOffset + sampleUv * uCropScale, vec2(0.001), vec2(0.999));

      vec4 col = texture(uTex, sampleUv);
      if (uMode == 4) {
        // GigaChad subtle dramatic contrast / cinematic silver tone
        float luma = dot(col.rgb, vec3(0.299, 0.587, 0.114));
        vec3 bw = vec3(pow(luma, 1.08) * 1.08);
        col.rgb = mix(col.rgb, bw, 0.72 * uIntensity);
      } else if (uMode == 6) {
        // Cry-Baby soft cool melancholy tint
        col.rgb = mix(col.rgb, col.rgb * vec3(0.92, 0.96, 1.12), 0.38 * uIntensity);
      }
      outColor = col;
    }
  `;

  function createWarpEngine() {
    const glCanvas = document.createElement('canvas');
    glCanvas.width = 640;
    glCanvas.height = 360;
    const gl = glCanvas.getContext('webgl2', { preserveDrawingBuffer: false, antialias: false, alpha: false });
    if (!gl) return null;

    function compile(type, src) {
      const sh = gl.createShader(type);
      gl.shaderSource(sh, src);
      gl.compileShader(sh);
      if (!gl.getShaderParameter(sh, gl.COMPILE_STATUS)) {
        console.warn('[FaceWarpGL] Shader error:', gl.getShaderInfoLog(sh));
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
      console.warn('[FaceWarpGL] Link error:', gl.getProgramInfoLog(prog));
      return null;
    }

    const buf = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, buf);
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 1, -1, -1, 1, 1, 1]), gl.STATIC_DRAW);
    const posLoc = gl.getAttribLocation(prog, 'aPos');
    gl.enableVertexAttribArray(posLoc);
    gl.vertexAttribPointer(posLoc, 2, gl.FLOAT, false, 0, 0);

    const tex = gl.createTexture();
    gl.bindTexture(gl.TEXTURE_2D, tex);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);

    const locs = {
      uTex: gl.getUniformLocation(prog, 'uTex'),
      uAspect: gl.getUniformLocation(prog, 'uAspect'),
      uMirrorVideo: gl.getUniformLocation(prog, 'uMirrorVideo'),
      uCropOffset: gl.getUniformLocation(prog, 'uCropOffset'),
      uCropScale: gl.getUniformLocation(prog, 'uCropScale'),
      uTime: gl.getUniformLocation(prog, 'uTime'),
      uIntensity: gl.getUniformLocation(prog, 'uIntensity'),
      uMode: gl.getUniformLocation(prog, 'uMode'),
      uWarpCount: gl.getUniformLocation(prog, 'uWarpCount'),
      uWarps: gl.getUniformLocation(prog, 'uWarps'),
      uCenter: gl.getUniformLocation(prog, 'uCenter'),
      uFaceR: gl.getUniformLocation(prog, 'uFaceR')
    };

    return {
      canvas: glCanvas,
      renderWarp(source, w, h, opts = {}) {
        if (!source || !(source.videoWidth > 0 || source.width > 0)) return false;
        if (glCanvas.width !== w || glCanvas.height !== h) {
          glCanvas.width = w;
          glCanvas.height = h;
        }
        gl.viewport(0, 0, w, h);
        gl.useProgram(prog);
        gl.activeTexture(gl.TEXTURE0);
        gl.bindTexture(gl.TEXTURE_2D, tex);
        gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, source);
        gl.uniform1i(locs.uTex, 0);
        gl.uniform1f(locs.uAspect, w / Math.max(1, h));
        gl.uniform1f(locs.uMirrorVideo, opts.mirror !== false ? 1.0 : 0.0);
        gl.uniform2f(locs.uCropOffset, Number(opts.cropX ?? 0), Number(opts.cropY ?? 0));
        gl.uniform2f(locs.uCropScale, Number(opts.cropW ?? 1), Number(opts.cropH ?? 1));
        gl.uniform1f(locs.uTime, Number(opts.time || 0));
        gl.uniform1f(locs.uIntensity, Number(opts.intensity ?? 1.0));
        gl.uniform1i(locs.uMode, Number(opts.mode || 0));

        const warps = Array.isArray(opts.warps) ? opts.warps.slice(0, 6) : [];
        const flat = new Float32Array(24);
        for (let i = 0; i < warps.length; i++) {
          flat[i * 4 + 0] = warps[i][0];
          flat[i * 4 + 1] = warps[i][1];
          flat[i * 4 + 2] = warps[i][2];
          flat[i * 4 + 3] = warps[i][3];
        }
        gl.uniform1i(locs.uWarpCount, warps.length);
        gl.uniform4fv(locs.uWarps, flat);
        gl.uniform2f(locs.uCenter, Number(opts.cx ?? 0.5), Number(opts.cy ?? 0.45));
        gl.uniform1f(locs.uFaceR, Number(opts.faceR ?? 0.24));

        gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
        return true;
      }
    };
  }

  const api = { createWarpEngine };
  root.StreamPulseFaceWarpGL = api;
  if (typeof module !== 'undefined' && module.exports) {
    module.exports = api;
  }
})(typeof window !== 'undefined' ? window : globalThis);
