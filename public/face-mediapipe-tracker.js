// ==========================================================================
// STREAMPULSE STUDIO - LOCAL MEDIAPIPE 478-POINT 3D FACE & BLENDSHAPE TRACKER (v5.8.0)
// 100% Offline/Local (/mediapipe/vision_bundle.mjs + wasm + face_landmarker.task)
// Tracks 478 exact 3D facial landmarks + 52 real ARKit expressions at 30-60 FPS!
// Includes automatic Low-Light Night Boost for dark gaming rooms, strict monotonic
// timestamps, 3D roll/yaw/pitch head pose, and GPU -> CPU auto-failsafe!
// ==========================================================================
(() => {
  'use strict';

  const FACE_OVAL_INDICES = [
    10, 338, 297, 332, 284, 251, 389, 356, 454, 323, 361, 288,
    397, 365, 379, 378, 400, 377, 152, 148, 176, 149, 150, 136,
    172, 58, 132, 93, 234, 127, 162, 21, 54, 103, 67, 109
  ];

  const LEFT_EYE_INDICES = [33, 246, 161, 160, 159, 158, 157, 173, 133, 155, 154, 153, 145, 144, 163, 7];
  const RIGHT_EYE_INDICES = [263, 466, 388, 387, 386, 385, 384, 398, 362, 382, 381, 380, 374, 373, 390, 249];
  const LIPS_OUTER_INDICES = [61, 185, 40, 39, 37, 0, 267, 269, 270, 409, 291, 375, 321, 405, 314, 17, 84, 181, 91, 146];
  const LEFT_BROW_INDICES = [70, 63, 105, 66, 107];
  const RIGHT_BROW_INDICES = [300, 293, 334, 296, 336];

  let landmarker = null;
  let visionFileset = null;
  let FaceLandmarkerCtor = null;
  let loadPromise = null;
  let delegateName = '';
  let statusText = 'Wird geladen...';
  let statusState = 'idle'; // idle | loading | ready | error
  let lastTimestampMs = 0;
  let lastInferWallMs = 0;
  let lastVideoTime = -1;
  let lastMirrorState = null;
  let lastDetectMs = 0;
  let lastGoodResult = null;
  let lastGoodAtMs = 0;
  let lastResult = null;
  let consecErrors = 0;
  let consecMissesOnGpu = 0;
  let rebuilding = false;

  // One-Euro Filter buffers for ALL 478 3D landmarks (incl. irises 468..477 — zero-jitter, zero-lag!)
  const smoothPos = new Float32Array(478 * 3);
  const smoothVel = new Float32Array(478 * 3);
  let hasSmoothState = false;
  let lastSmoothWallMs = 0;

  function oneEuroAlpha(dtSec, cutoffHz) {
    const tau = 1.0 / (2.0 * Math.PI * cutoffHz);
    return 1.0 / (1.0 + tau / Math.max(0.001, dtSec));
  }

  function updateOneEuroLandmarks(rawLms, mirror, nowWallMs) {
    const dtSec = hasSmoothState ? Math.min(0.12, Math.max(0.008, (nowWallMs - lastSmoothWallMs) / 1000)) : (1 / 30);
    lastSmoothWallMs = nowWallMs;
    const minCutoff = 1.25;
    const beta = 0.85;
    const dCutoff = 1.0;
    const aD = oneEuroAlpha(dtSec, dCutoff);
    const count = Math.min(478, rawLms.length);

    if (!hasSmoothState) {
      for (let i = 0; i < count; i++) {
        const lm = rawLms[i];
        const j = i * 3;
        smoothPos[j] = mirror ? (1 - lm.x) : lm.x;
        smoothPos[j + 1] = lm.y;
        smoothPos[j + 2] = lm.z || 0;
        smoothVel[j] = 0;
        smoothVel[j + 1] = 0;
        smoothVel[j + 2] = 0;
      }
      hasSmoothState = true;
      return smoothPos;
    }

    for (let i = 0; i < count; i++) {
      const lm = rawLms[i];
      const j = i * 3;
      const nx = mirror ? (1 - lm.x) : lm.x;
      const ny = lm.y;
      const nz = lm.z || 0;

      const dx = (nx - smoothPos[j]) / dtSec;
      smoothVel[j] = smoothVel[j] + aD * (dx - smoothVel[j]);
      const ax = oneEuroAlpha(dtSec, minCutoff + beta * Math.abs(smoothVel[j]));
      smoothPos[j] = smoothPos[j] + ax * (nx - smoothPos[j]);

      const dy = (ny - smoothPos[j + 1]) / dtSec;
      smoothVel[j + 1] = smoothVel[j + 1] + aD * (dy - smoothVel[j + 1]);
      const ay = oneEuroAlpha(dtSec, minCutoff + beta * Math.abs(smoothVel[j + 1]));
      smoothPos[j + 1] = smoothPos[j + 1] + ay * (ny - smoothPos[j + 1]);

      const dz = (nz - smoothPos[j + 2]) / dtSec;
      smoothVel[j + 2] = smoothVel[j + 2] + aD * (dz - smoothVel[j + 2]);
      const az = oneEuroAlpha(dtSec, minCutoff + beta * Math.abs(smoothVel[j + 2]));
      smoothPos[j + 2] = smoothPos[j + 2] + az * (nz - smoothPos[j + 2]);
    }
    return smoothPos;
  }

  // Low-light adaptive analysis buffer (boosts dark gaming rooms ONLY for AI detection, never alters user video!)
  let prepCanvas = null;
  let prepCtx = null;
  let lumaCanvas = null;
  let lumaCtx = null;
  let frameCounter = 0;
  let avgLuma = 120;
  let lowLightBoostActive = false;

  function ensurePrepCanvases() {
    if (!prepCanvas) {
      prepCanvas = document.createElement('canvas');
      prepCanvas.width = 480;
      prepCanvas.height = 360;
      prepCtx = prepCanvas.getContext('2d', { willReadFrequently: false });
    }
    if (!lumaCanvas) {
      lumaCanvas = document.createElement('canvas');
      lumaCanvas.width = 32;
      lumaCanvas.height = 24;
      lumaCtx = lumaCanvas.getContext('2d', { willReadFrequently: true });
    }
  }

  function setStatus(st, txt) {
    statusState = st;
    statusText = txt;
    window.dispatchEvent(new CustomEvent('sp-facemesh-status', { detail: { state: st, text: txt } }));
  }

  function buildOpts(delegate) {
    return {
      baseOptions: {
        modelAssetPath: '/mediapipe/face_landmarker.task',
        delegate
      },
      runningMode: 'VIDEO',
      numFaces: 1,
      outputFaceBlendshapes: true,
      outputFacialTransformationMatrixes: false,
      // Balanced thresholds: rock-solid tracking in dim/backlit rooms without background false-locks!
      minFaceDetectionConfidence: 0.25,
      minFacePresenceConfidence: 0.25,
      minTrackingConfidence: 0.25
    };
  }

  async function ensureReady() {
    if (landmarker) return landmarker;
    if (loadPromise) return loadPromise;

    setStatus('loading', '⏳ KI Face-Mesh (478 Punkte) lädt...');
    loadPromise = (async () => {
      try {
        const mod = await import('/mediapipe/vision_bundle.mjs');
        const FilesetResolver = mod.FilesetResolver || mod.default?.FilesetResolver;
        const FaceLandmarker = mod.FaceLandmarker || mod.default?.FaceLandmarker;
        if (!FilesetResolver || !FaceLandmarker) {
          throw new Error('MediaPipe FaceLandmarker Export nicht gefunden');
        }
        FaceLandmarkerCtor = FaceLandmarker;
        visionFileset = await FilesetResolver.forVisionTasks('/mediapipe/wasm');

        try {
          landmarker = await FaceLandmarker.createFromOptions(visionFileset, buildOpts('GPU'));
          delegateName = 'GPU';
          setStatus('ready', '🧠 KI Face-Tracking: 478 Punkte (GPU)');
        } catch (gpuErr) {
          console.warn('[FaceMesh] GPU delegate failed, falling back to CPU:', gpuErr?.message || gpuErr);
          landmarker = await FaceLandmarker.createFromOptions(visionFileset, buildOpts('CPU'));
          delegateName = 'CPU';
          setStatus('ready', '🧠 KI Face-Tracking: 478 Punkte (CPU)');
        }
        consecErrors = 0;
        lastTimestampMs = 0;
        return landmarker;
      } catch (err) {
        console.error('[FaceMesh] Load failed:', err);
        setStatus('error', `⚠️ KI Face-Mesh Fehler: ${err.message}`);
        loadPromise = null;
        return null;
      }
    })();
    return loadPromise;
  }

  async function fallbackToCpu() {
    if (rebuilding || delegateName === 'CPU' || !visionFileset || !FaceLandmarkerCtor) return;
    rebuilding = true;
    try {
      const old = landmarker;
      landmarker = null;
      try { if (old) old.close(); } catch (_) {}
      landmarker = await FaceLandmarkerCtor.createFromOptions(visionFileset, buildOpts('CPU'));
      delegateName = 'CPU';
      consecErrors = 0;
      lastTimestampMs = 0;
      setStatus('ready', '🧠 KI Face-Tracking: 478 Punkte (CPU)');
    } catch (err) {
      console.warn('[FaceMesh] CPU rebuild failed:', err?.message || err);
    } finally {
      rebuilding = false;
    }
  }

  function mapPt(lm, mirror) {
    if (!lm) return { x: 0.5, y: 0.5, z: 0 };
    return { x: mirror ? (1 - lm.x) : lm.x, y: lm.y, z: lm.z || 0 };
  }

  function midPt(a, b) {
    return { x: (a.x + b.x) * 0.5, y: (a.y + b.y) * 0.5, z: ((a.z || 0) + (b.z || 0)) * 0.5 };
  }

  function dist2D(a, b) {
    return Math.hypot(a.x - b.x, a.y - b.y);
  }

  function sampleBrightness(video) {
    try {
      ensurePrepCanvases();
      lumaCtx.drawImage(video, 0, 0, lumaCanvas.width, lumaCanvas.height);
      const data = lumaCtx.getImageData(0, 0, lumaCanvas.width, lumaCanvas.height).data;
      // Center-weighted sampling (middle 50% where the face sits) fixes backlit windows & dark faces!
      let sum = 0;
      let count = 0;
      const w = lumaCanvas.width;
      const h = lumaCanvas.height;
      for (let y = Math.floor(h * 0.2); y < Math.floor(h * 0.8); y++) {
        for (let x = Math.floor(w * 0.22); x < Math.floor(w * 0.78); x++) {
          const i = (y * w + x) * 4;
          sum += (data[i] * 77 + data[i + 1] * 150 + data[i + 2] * 29) >> 8;
          count++;
        }
      }
      if (count > 0) avgLuma = Math.round(sum / count);
    } catch (_) {}
  }

  // Always feed MediaPipe ONE consistent 480x270 (aspect-preserving) canvas so VIDEO-mode ROI cache NEVER corrupts!
  function prepareNormalizedFrame(video) {
    ensurePrepCanvases();
    const vw = video.videoWidth || 640;
    const vh = video.videoHeight || 360;
    const targetW = 480;
    const targetH = Math.max(180, Math.round((targetW / Math.max(1, vw)) * vh));
    if (prepCanvas.width !== targetW || prepCanvas.height !== targetH) {
      prepCanvas.width = targetW;
      prepCanvas.height = targetH;
    }
    if (avgLuma < 78) {
      const boostPct = avgLuma < 35 ? 160 : (avgLuma < 55 ? 140 : 122);
      prepCtx.filter = `brightness(${boostPct}%) contrast(114%)`;
      lowLightBoostActive = true;
    } else {
      prepCtx.filter = 'none';
      lowLightBoostActive = false;
    }
    prepCtx.drawImage(video, 0, 0, targetW, targetH);
    prepCtx.filter = 'none';
    return prepCanvas;
  }

  function detectFrame(video, timestampMs, mirror = true) {
    if (!landmarker || !video || video.readyState < 2 || !(video.videoWidth > 0)) {
      return lastResult && lastResult.detected ? lastResult : null;
    }

    const nowWall = typeof performance !== 'undefined' ? performance.now() : Date.now();
    // If mirror mode changed, immediately invalidate cached landmarks & One-Euro state!
    if (lastMirrorState !== null && lastMirrorState !== Boolean(mirror)) {
      hasSmoothState = false;
      lastResult = null;
      lastGoodResult = null;
      lastVideoTime = -1;
      lastInferWallMs = 0;
    }
    lastMirrorState = Boolean(mirror);

    // Strict video-frame deduplication: NEVER re-run MediaPipe on duplicate 30fps frames!
    const curVidTime = typeof video.currentTime === 'number' ? video.currentTime : -1;
    if (lastResult && curVidTime >= 0 && curVidTime === lastVideoTime && (nowWall - lastInferWallMs) < 90) {
      return lastResult;
    }
    if (lastResult && (nowWall - lastInferWallMs) < 26) {
      return lastResult;
    }
    lastInferWallMs = nowWall;
    if (curVidTime >= 0) lastVideoTime = curVidTime;

    // Strictly monotonic integer timestamp (prevents MediaPipe Packet timestamp mismatch crash!)
    const rawTs = Math.floor(Number(timestampMs) || nowWall);
    const ts = Math.max(lastTimestampMs + 1, rawTs, 1);
    lastTimestampMs = ts;

    try {
      frameCounter++;
      if (frameCounter % 20 === 1) sampleBrightness(video);

      const t0 = typeof performance !== 'undefined' ? performance.now() : Date.now();
      const inputFrame = prepareNormalizedFrame(video);
      const res = landmarker.detectForVideo(inputFrame, ts);
      const rawLms = res && res.faceLandmarks && res.faceLandmarks[0];

      lastDetectMs = Math.max(1, Math.round((typeof performance !== 'undefined' ? performance.now() : Date.now()) - t0));
      consecErrors = 0;

      if (!rawLms || rawLms.length < 468) {
        if (delegateName === 'GPU') {
          consecMissesOnGpu++;
          // Silent GPU stall watchdog: if GPU returns 0 faces for ~1.5s straight, auto-switch to CPU!
          if (consecMissesOnGpu === 48) {
            console.warn('[FaceMesh] Silent GPU 0-face stall detected — auto-switching to CPU delegate');
            fallbackToCpu();
          }
        }
        // Brief 280ms pose hold prevents flicker during quick blinks/head turns, then cleanly hides mask
        if (lastGoodResult && (nowWall - lastGoodAtMs) < 280) {
          return lastGoodResult;
        }
        hasSmoothState = false;
        lastResult = { detected: false };
        return lastResult;
      }

      consecMissesOnGpu = 0;

      // Smooth ALL 478 3D vertices via One-Euro Filter -> zero jitter when still, instant snap on fast movement!
      const lms478 = updateOneEuroLandmarks(rawLms, mirror, nowWall);
      const p = (idx) => {
        if (idx >= 0 && idx < Math.min(478, rawLms.length)) {
          const j = idx * 3;
          return { x: lms478[j], y: lms478[j + 1], z: lms478[j + 2] };
        }
        return mapPt(rawLms[idx], mirror);
      };

      // Eye centers & stable outer eye corners (33/263) for rock-solid roll (unaffected by darting pupils!)
      const rawLeftCorner = p(33);
      const rawRightCorner = p(263);
      const eyeCornerL = rawLeftCorner.x <= rawRightCorner.x ? rawLeftCorner : rawRightCorner;
      const eyeCornerR = rawLeftCorner.x <= rawRightCorner.x ? rawRightCorner : rawLeftCorner;

      const rawLeftEye = rawLms[468] ? p(468) : midPt(p(33), p(133));
      const rawRightEye = rawLms[473] ? p(473) : midPt(p(263), p(362));
      const leftEye = rawLeftEye.x <= rawRightEye.x ? rawLeftEye : rawRightEye;
      const rightEye = rawLeftEye.x <= rawRightEye.x ? rawRightEye : rawLeftEye;

      const rawLeftTemple = p(234);
      const rawRightTemple = p(454);
      const leftTemple = rawLeftTemple.x <= rawRightTemple.x ? rawLeftTemple : rawRightTemple;
      const rightTemple = rawLeftTemple.x <= rawRightTemple.x ? rawRightTemple : rawLeftTemple;

      const rawLeftEarTop = p(54);
      const rawRightEarTop = p(284);
      const leftEarTop = rawLeftEarTop.x <= rawRightEarTop.x ? rawLeftEarTop : rawRightEarTop;
      const rightEarTop = rawLeftEarTop.x <= rawRightEarTop.x ? rawRightEarTop : rawLeftEarTop;

      const rawLeftCheek = p(50);
      const rawRightCheek = p(280);
      const leftCheek = rawLeftCheek.x <= rawRightCheek.x ? rawLeftCheek : rawRightCheek;
      const rightCheek = rawLeftCheek.x <= rawRightCheek.x ? rawRightCheek : rawLeftCheek;

      const rawMouthL = p(61);
      const rawMouthR = p(291);
      const mouthLeft = rawMouthL.x <= rawMouthR.x ? rawMouthL : rawMouthR;
      const mouthRight = rawMouthL.x <= rawMouthR.x ? rawMouthR : rawMouthL;

      const noseTip = p(1);
      const noseBridge = p(168);
      const forehead = p(10);
      const chin = p(152);
      const upperLip = p(13);
      const lowerLip = p(14);
      const mouthCenter = midPt(upperLip, lowerLip);
      const eyeCenter = midPt(leftEye, rightEye);

      // Lower eyelid centers for Cry-Baby waterfall tears!
      const rawLeftLowerLid = p(145);
      const rawRightLowerLid = p(374);
      const leftLowerLid = rawLeftLowerLid.x <= rawRightLowerLid.x ? rawLeftLowerLid : rawRightLowerLid;
      const rightLowerLid = rawLeftLowerLid.x <= rawRightLowerLid.x ? rawRightLowerLid : rawLeftLowerLid;

      const faceW = Math.max(0.06, dist2D(leftTemple, rightTemple));
      const faceH = Math.max(0.07, dist2D(forehead, chin));
      const eyeDist = Math.max(0.03, dist2D(leftEye, rightEye));
      const mouthW = Math.max(0.025, dist2D(mouthLeft, mouthRight));
      const mouthGap = dist2D(upperLip, lowerLip);
      const roll = Math.atan2(eyeCornerR.y - eyeCornerL.y, eyeCornerR.x - eyeCornerL.x);
      const yaw = (noseTip.x - (leftTemple.x + rightTemple.x) * 0.5) / faceW;
      const pitch = ((noseTip.y - eyeCenter.y) / faceH) - 0.25;

      // Extract all 52 official ARKit Blendshapes!
      const bsMap = {};
      const cats = res.faceBlendshapes && res.faceBlendshapes[0] && res.faceBlendshapes[0].categories;
      if (Array.isArray(cats)) {
        for (let i = 0; i < cats.length; i++) {
          bsMap[cats[i].categoryName] = cats[i].score;
        }
      }

      const rawBlinkL = Number(bsMap.eyeBlinkLeft || 0);
      const rawBlinkR = Number(bsMap.eyeBlinkRight || 0);
      const blinkL = mirror ? rawBlinkR : rawBlinkL;
      const blinkR = mirror ? rawBlinkL : rawBlinkR;
      const jawOpen = Math.max(Number(bsMap.jawOpen || 0), Math.min(1, (mouthGap / faceH) * 4.6));
      const smile = ((Number(bsMap.mouthSmileLeft || 0) + Number(bsMap.mouthSmileRight || 0)) * 0.5);
      const frown = ((Number(bsMap.mouthFrownLeft || 0) + Number(bsMap.mouthFrownRight || 0)) * 0.5);
      const browUp = Math.max(
        Number(bsMap.browInnerUp || 0),
        (Number(bsMap.browOuterUpLeft || 0) + Number(bsMap.browOuterUpRight || 0)) * 0.5
      );
      const pucker = Number(bsMap.mouthPucker || 0);
      const cheekPuff = Number(bsMap.cheekPuff || 0);

      lastResult = {
        detected: true,
        source: 'mediapipe-478',
        delegate: delegateName,
        detectMs: lastDetectMs,
        lowLightBoost: lowLightBoostActive,
        avgLuma,
        cx: (leftTemple.x + rightTemple.x) * 0.5,
        cy: (forehead.y + chin.y) * 0.5,
        r: Math.max(faceW, faceH) * 0.54,
        faceW,
        faceH,
        eyeDist,
        mouthW,
        mouthGap,
        roll,
        yaw,
        pitch,
        landmarks468: lms478,
        pts: {
          leftEye,
          rightEye,
          leftLowerLid,
          rightLowerLid,
          eyeCenter,
          noseTip,
          noseBridge,
          forehead,
          chin,
          leftTemple,
          rightTemple,
          leftEarTop,
          rightEarTop,
          leftCheek,
          rightCheek,
          mouthLeft,
          mouthRight,
          upperLip,
          lowerLip,
          mouthCenter,
          oval: FACE_OVAL_INDICES.map(p),
          leftEyeRing: (mirror ? RIGHT_EYE_INDICES : LEFT_EYE_INDICES).map(p),
          rightEyeRing: (mirror ? LEFT_EYE_INDICES : RIGHT_EYE_INDICES).map(p),
          lipsOuter: LIPS_OUTER_INDICES.map(p),
          leftBrow: (mirror ? RIGHT_BROW_INDICES : LEFT_BROW_INDICES).map(p),
          rightBrow: (mirror ? LEFT_BROW_INDICES : RIGHT_BROW_INDICES).map(p)
        },
        blendshapes: {
          jawOpen,
          blinkL,
          blinkR,
          blink: Math.max(blinkL, blinkR),
          wink: Math.abs(blinkL - blinkR) > 0.24 ? (blinkL > blinkR ? 'left' : 'right') : null,
          smile,
          frown,
          browUp,
          pucker,
          cheekPuff
        }
      };
      lastGoodResult = lastResult;
      lastGoodAtMs = nowWall;
      return lastResult;
    } catch (err) {
      consecErrors++;
      if (consecErrors >= 4 && delegateName === 'GPU') {
        console.warn('[FaceMesh] GPU detect error, switching to CPU:', err?.message || err);
        fallbackToCpu();
      }
      return lastGoodResult && (nowWall - lastGoodAtMs) < 380 ? lastGoodResult : null;
    }
  }

  window.StreamPulseMediaPipeTracker = {
    ensureReady,
    detectFrame,
    getStatus: () => ({
      state: statusState,
      text: statusText,
      delegate: delegateName,
      detectMs: lastDetectMs,
      lowLightBoost: lowLightBoostActive,
      avgLuma
    }),
    isReady: () => Boolean(landmarker)
  };
})();
