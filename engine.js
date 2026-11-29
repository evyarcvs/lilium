(() => {
  'use strict';

  const Botany = window.LiliesBotany;
  const Shaders = window.LiliesShaders;

  // --- Minimal 4x4 Column-Major Matrix Utilities ---
  function mat4Perspective(out, fovy, aspect, near, far) {
    const f = 1.0 / Math.tan(fovy * 0.5);
    const nf = 1.0 / (near - far);
    out.fill(0);
    out[0] = f / aspect;
    out[5] = f;
    out[10] = (far + near) * nf;
    out[11] = -1;
    out[14] = 2 * far * near * nf;
    return out;
  }

  function mat4LookAt(out, eye, target, up) {
    let zx = eye[0] - target[0];
    let zy = eye[1] - target[1];
    let zz = eye[2] - target[2];
    let len = Math.hypot(zx, zy, zz) || 1;
    zx /= len; zy /= len; zz /= len;

    let xx = up[1] * zz - up[2] * zy;
    let xy = up[2] * zx - up[0] * zz;
    let xz = up[0] * zy - up[1] * zx;
    len = Math.hypot(xx, xy, xz) || 1;
    xx /= len; xy /= len; xz /= len;

    const yx = zy * xz - zz * xy;
    const yy = zz * xx - zx * xz;
    const yz = zx * xy - zy * xx;

    out[0] = xx;  out[1] = yx;  out[2] = zx;  out[3] = 0;
    out[4] = xy;  out[5] = yy;  out[6] = zy;  out[7] = 0;
    out[8] = xz;  out[9] = yz;  out[10] = zz; out[11] = 0;
    out[12] = -(xx * eye[0] + xy * eye[1] + xz * eye[2]);
    out[13] = -(yx * eye[0] + yy * eye[1] + yz * eye[2]);
    out[14] = -(zx * eye[0] + zy * eye[1] + zz * eye[2]);
    out[15] = 1;
    return out;
  }

  function clamp(v, lo, hi) { return v < lo ? lo : v > hi ? hi : v; }
  function smoothstep(e0, e1, x) {
    const t = clamp((x - e0) / (e1 - e0), 0, 1);
    return t * t * (3 - 2 * t);
  }
  function lerp(a, b, t) { return a + (b - a) * t; }

  // --- WebGL2 Compilation Helpers ---
  function compileShader(gl, type, source) {
    const shader = gl.createShader(type);
    gl.shaderSource(shader, source);
    gl.compileShader(shader);
    if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS)) {
      const log = gl.getShaderInfoLog(shader);
      gl.deleteShader(shader);
      throw new Error(`Shader compile error:\n${log}`);
    }
    return shader;
  }

  function createProgram(gl, vsSrc, fsSrc) {
    const vs = compileShader(gl, gl.VERTEX_SHADER, vsSrc);
    const fs = compileShader(gl, gl.FRAGMENT_SHADER, fsSrc);
    const prog = gl.createProgram();
    gl.attachShader(prog, vs);
    gl.attachShader(prog, fs);
    gl.linkProgram(prog);
    gl.deleteShader(vs);
    gl.deleteShader(fs);
    if (!gl.getProgramParameter(prog, gl.LINK_STATUS)) {
      const log = gl.getProgramInfoLog(prog);
      gl.deleteProgram(prog);
      throw new Error(`Program link error:\n${log}`);
    }
    return prog;
  }

  function getUniforms(gl, prog, names) {
    const map = {};
    for (const name of names) {
      map[name] = gl.getUniformLocation(prog, name);
    }
    return map;
  }

  // --- High-DPI Monospace ASCII Glyph Atlas Generator ---
  const RAMP_GLYPHS = [' ', '.', ',', ':', ';', '-', '~', '+', '=', '*', 'x', 'X', '%', '#', '&', '@'];
  const EDGE_GLYPHS = ['|', '/', '-', '\\', '*', '+'];

  const DENSITY_PRESETS = [
    { name: 'fine',   cssW: 5,  cssH: 9 },
    { name: 'medium', cssW: 7,  cssH: 12 },
    { name: 'macro',  cssW: 10, cssH: 17 },
  ];

  const VIEW_MODES = ['ascii', 'hybrid', 'botanical'];

  function buildGlyphAtlasTexture(gl, existingTex, cellW, cellH) {
    const cols = Math.max(RAMP_GLYPHS.length, EDGE_GLYPHS.length);
    const rows = 2;
    // 2x oversampled rasterization for razor-sharp, smooth antialiased strokes
    const scale = 2;
    const cw = Math.max(8, Math.round(cellW * scale));
    const ch = Math.max(12, Math.round(cellH * scale));

    const off = document.createElement('canvas');
    off.width = cols * cw;
    off.height = rows * ch;
    const ctx = off.getContext('2d', { alpha: false });

    ctx.fillStyle = '#000000';
    ctx.fillRect(0, 0, off.width, off.height);

    const fontSize = Math.round(ch * 0.90);
    ctx.font = `600 ${fontSize}px "JetBrains Mono", "Cascadia Code", "SF Mono", "Fira Code", Consolas, ui-monospace, monospace`;
    ctx.fillStyle = '#ffffff';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';

    // Row 0: Perceptually sorted luminance ramp
    for (let i = 0; i < RAMP_GLYPHS.length; i++) {
      const chStr = RAMP_GLYPHS[i];
      if (chStr === ' ') continue;
      const cx = i * cw + cw * 0.5;
      const cy = ch * 0.53;
      ctx.fillText(chStr, cx, cy);
    }

    // Row 1: Directional contour & spark strokes
    for (let i = 0; i < EDGE_GLYPHS.length; i++) {
      const chStr = EDGE_GLYPHS[i];
      const cx = i * cw + cw * 0.5;
      const cy = ch + ch * 0.53;
      ctx.fillText(chStr, cx, cy);
    }

    const tex = existingTex || gl.createTexture();
    gl.bindTexture(gl.TEXTURE_2D, tex);
    gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, false);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, gl.RGBA, gl.UNSIGNED_BYTE, off);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    gl.bindTexture(gl.TEXTURE_2D, null);
    return tex;
  }

  // --- Main Application ---
  function init() {
    const stage = document.getElementById('stage');
    const canvas = document.getElementById('ascii-canvas');
    const fallbackEl = document.getElementById('fallback-message');
    const btnReplay = document.getElementById('btn-replay');
    const btnPause = document.getElementById('btn-pause');
    const bloomRange = document.getElementById('bloom-range');
    const bloomReadout = document.getElementById('bloom-readout');
    const btnPalette = document.getElementById('btn-palette');
    const paletteValue = document.getElementById('palette-value');
    const btnDensity = document.getElementById('btn-density');
    const densityValue = document.getElementById('density-value');
    const btnMode = document.getElementById('btn-mode');
    const modeValue = document.getElementById('mode-value');

    const gl = canvas.getContext('webgl2', {
      alpha: false,
      antialias: false,
      depth: false,
      stencil: false,
      powerPreference: 'high-performance',
      preserveDrawingBuffer: false,
    });

    if (!gl) {
      fallbackEl.hidden = false;
      return;
    }

    // Check reduced motion preference
    const reducedMotionQuery = window.matchMedia('(prefers-reduced-motion: reduce)');
    let prefersReducedMotion = reducedMotionQuery.matches;

    // Compile all WebGL2 programs
    const stemProg = createProgram(gl, Shaders.STEM_VS, Shaders.STEM_FS);
    const leafProg = createProgram(gl, Shaders.LEAF_VS, Shaders.LEAF_FS);
    const flowerProg = createProgram(gl, Shaders.FLOWER_VS, Shaders.FLOWER_FS);
    const organProg = createProgram(gl, Shaders.ORGAN_VS, Shaders.ORGAN_FS);
    const particleProg = createProgram(gl, Shaders.PARTICLE_VS, Shaders.PARTICLE_FS);
    const asciiProg = createProgram(gl, Shaders.QUAD_VS, Shaders.ASCII_FS);

    const uStem = getUniforms(gl, stemProg, [
      'uView', 'uProj', 'uP0', 'uP1', 'uP2', 'uP3', 'uRadii', 'uGrow',
      'uTime', 'uWindStrength', 'uShade', 'uFoliageBase', 'uFoliageTip',
      'uKeyLightDir', 'uRimLightDir', 'uCameraPos',
    ]);
    const uLeaf = getUniforms(gl, leafProg, [
      'uView', 'uProj', 'uRootPos', 'uParams', 'uDims',
      'uTime', 'uWindStrength', 'uShade', 'uFoliageBase', 'uFoliageTip',
      'uKeyLightDir', 'uRimLightDir', 'uCameraPos',
    ]);
    const uFlower = getUniforms(gl, flowerProg, [
      'uView', 'uProj', 'uHeadMatrix', 'uBloom', 'uBudGrow', 'uReflex',
      'uSeed', 'uTime', 'uWindStrength',
      'uColThroat', 'uColMid', 'uColEdge', 'uColSpot', 'uSpotDensity',
      'uKeyLightDir', 'uRimLightDir', 'uCameraPos',
    ]);
    const uOrgan = getUniforms(gl, organProg, [
      'uView', 'uProj', 'uHeadMatrix', 'uBloom', 'uBudGrow', 'uSeed',
      'uTime', 'uWindStrength', 'uFoliageBase', 'uColThroat', 'uColMid', 'uColAnther',
      'uKeyLightDir', 'uRimLightDir', 'uCameraPos',
    ]);
    const uParticle = getUniforms(gl, particleProg, [
      'uView', 'uProj', 'uTime', 'uParticleFade', 'uCellSizePx',
    ]);
    const uAscii = getUniforms(gl, asciiProg, [
      'uColorTex', 'uMetaTex', 'uAtlasTex', 'uResolution', 'uCellSize',
      'uRampCount', 'uEdgeCount', 'uViewMode',
    ]);

    // --- Build Static Parametric Meshes & VAOs ---
    const arrangement = Botany.buildBouquetArrangement();

    // 1. Stem VAO
    const stemGeo = Botany.buildStemTubeGeometry(8, 30);
    const stemVAO = gl.createVertexArray();
    gl.bindVertexArray(stemVAO);
    const stemVBO = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, stemVBO);
    gl.bufferData(gl.ARRAY_BUFFER, stemGeo.vertices, gl.STATIC_DRAW);
    gl.enableVertexAttribArray(0);
    gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);
    const stemIBO = gl.createBuffer();
    gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, stemIBO);
    gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, stemGeo.indices, gl.STATIC_DRAW);

    // 2. Leaf VAO
    const leafGeo = Botany.buildLeafGridGeometry(6, 14);
    const leafVAO = gl.createVertexArray();
    gl.bindVertexArray(leafVAO);
    const leafVBO = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, leafVBO);
    gl.bufferData(gl.ARRAY_BUFFER, leafGeo.vertices, gl.STATIC_DRAW);
    gl.enableVertexAttribArray(0);
    gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);
    const leafIBO = gl.createBuffer();
    gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, leafIBO);
    gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, leafGeo.indices, gl.STATIC_DRAW);

    // 3. 6-Tepal Corolla VAO
    const corollaGeo = Botany.buildCorollaGeometry(14, 22);
    const corollaVAO = gl.createVertexArray();
    gl.bindVertexArray(corollaVAO);
    const corollaVBO = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, corollaVBO);
    gl.bufferData(gl.ARRAY_BUFFER, corollaGeo.vertices, gl.STATIC_DRAW);
    gl.enableVertexAttribArray(0);
    gl.vertexAttribPointer(0, 4, gl.FLOAT, false, 0, 0);
    const corollaIBO = gl.createBuffer();
    gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, corollaIBO);
    gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, corollaGeo.indices, gl.STATIC_DRAW);

    // 4. Floral Organs VAO
    const organGeo = Botany.buildFloralOrgansGeometry();
    const organVAO = gl.createVertexArray();
    gl.bindVertexArray(organVAO);
    const organPosVBO = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, organPosVBO);
    gl.bufferData(gl.ARRAY_BUFFER, organGeo.positions, gl.STATIC_DRAW);
    gl.enableVertexAttribArray(0);
    gl.vertexAttribPointer(0, 3, gl.FLOAT, false, 0, 0);
    const organMetaVBO = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, organMetaVBO);
    gl.bufferData(gl.ARRAY_BUFFER, organGeo.meta, gl.STATIC_DRAW);
    gl.enableVertexAttribArray(1);
    gl.vertexAttribPointer(1, 4, gl.FLOAT, false, 0, 0);
    const organIBO = gl.createBuffer();
    gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, organIBO);
    gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, organGeo.indices, gl.STATIC_DRAW);

    // 5. Floating 3D Pollen Particles VAO
    const pollenData = Botany.buildPollenParticles(260);
    const particleVAO = gl.createVertexArray();
    gl.bindVertexArray(particleVAO);
    const particleVBO = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, particleVBO);
    gl.bufferData(gl.ARRAY_BUFFER, pollenData.data, gl.STATIC_DRAW);
    gl.enableVertexAttribArray(0);
    gl.vertexAttribPointer(0, 4, gl.FLOAT, false, 32, 0);
    gl.enableVertexAttribArray(1);
    gl.vertexAttribPointer(1, 4, gl.FLOAT, false, 32, 16);

    // 6. Empty VAO for full-screen triangle post-process
    const quadVAO = gl.createVertexArray();
    gl.bindVertexArray(null);

    // --- Offscreen MRT FBO (Color + Normal/Depth/Material + Depth RB) ---
    let fbo = null;
    let colorTex = null;
    let metaTex = null;
    let depthRB = null;
    let atlasTex = null;

    let canvasW = 1;
    let canvasH = 1;
    let dpr = 1;
    let cellPxW = 7;
    let cellPxH = 12;

    function createAttachmentTex(w, h) {
      const t = gl.createTexture();
      gl.bindTexture(gl.TEXTURE_2D, t);
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, w, h, 0, gl.RGBA, gl.UNSIGNED_BYTE, null);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
      return t;
    }

    function rebuildFBO(w, h) {
      if (fbo) gl.deleteFramebuffer(fbo);
      if (colorTex) gl.deleteTexture(colorTex);
      if (metaTex) gl.deleteTexture(metaTex);
      if (depthRB) gl.deleteRenderbuffer(depthRB);

      colorTex = createAttachmentTex(w, h);
      metaTex = createAttachmentTex(w, h);
      depthRB = gl.createRenderbuffer();
      gl.bindRenderbuffer(gl.RENDERBUFFER, depthRB);
      gl.renderbufferStorage(gl.RENDERBUFFER, gl.DEPTH_COMPONENT24, w, h);

      fbo = gl.createFramebuffer();
      gl.bindFramebuffer(gl.FRAMEBUFFER, fbo);
      gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, colorTex, 0);
      gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT1, gl.TEXTURE_2D, metaTex, 0);
      gl.framebufferRenderbuffer(gl.FRAMEBUFFER, gl.DEPTH_ATTACHMENT, gl.RENDERBUFFER, depthRB);
      gl.drawBuffers([gl.COLOR_ATTACHMENT0, gl.COLOR_ATTACHMENT1]);
      gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    }

    // --- Interactive State ---
    const state = {
      paletteIdx: 0,
      densityIdx: 0,
      viewModeIdx: 0,

      // Timeline & Choreography (0..1 over ~7.2 seconds)
      timeline: prefersReducedMotion ? 1.0 : 0.0,
      durationSec: 7.2,
      simTime: 0.0,
      userPaused: false,
      hiddenPaused: false,
      scrubbing: false,

      // 3D Orbit Camera (spherical coordinates around bouquet center)
      target: [0.0, 2.04, 0.0],
      yaw: prefersReducedMotion ? 0.14 : -0.34,
      targetYaw: prefersReducedMotion ? 0.14 : -0.34,
      pitch: prefersReducedMotion ? 0.12 : 0.20,
      targetPitch: prefersReducedMotion ? 0.12 : 0.20,
      radius: prefersReducedMotion ? 8.35 : 8.95,
      targetRadius: prefersReducedMotion ? 8.35 : 8.95,
      autoOrbit: !prefersReducedMotion,
      dragging: false,
      lastPtrX: 0,
      lastPtrY: 0,
      pinchDist: 0,

      // Mouse light shimmer (-1..1)
      lightShiftX: 0,
      lightShiftY: 0,
      targetLightShiftX: 0,
      targetLightShiftY: 0,

      // Cached per-frame matrices
      viewMat: new Float32Array(16),
      projMat: new Float32Array(16),
    };

    const stemGrows = new Float32Array(arrangement.stems.length);
    const flowerPool = arrangement.flowers.map((fl) => ({
      fl,
      mat: new Float32Array(16),
      budGrow: 0,
      bloomVal: 0,
      cultivar: null,
    }));

    function resize() {
      dpr = Math.min(window.devicePixelRatio || 1, 2);
      const rect = canvas.getBoundingClientRect();
      const cssW = Math.max(1, rect.width);
      const cssH = Math.max(1, rect.height);
      const w = Math.max(1, Math.round(cssW * dpr));
      const h = Math.max(1, Math.round(cssH * dpr));

      const preset = DENSITY_PRESETS[state.densityIdx];
      // Slight responsive scaling on very narrow mobile screens so lilies preserve full detail
      const mobileScale = cssW < 540 ? 0.85 : 1.0;
      const newCellW = Math.max(5, Math.round(preset.cssW * mobileScale * dpr));
      const newCellH = Math.max(8, Math.round(preset.cssH * mobileScale * dpr));

      if (w !== canvasW || h !== canvasH) {
        canvasW = w;
        canvasH = h;
        canvas.width = w;
        canvas.height = h;
        rebuildFBO(w, h);
      }

      if (!atlasTex || newCellW !== cellPxW || newCellH !== cellPxH) {
        cellPxW = newCellW;
        cellPxH = newCellH;
        atlasTex = buildGlyphAtlasTexture(gl, atlasTex, cellPxW, cellPxH);
      }
    }

    resize();
    window.addEventListener('resize', resize);

    // Subtle UI fade after initial orientation
    let idleTimer = 0;
    function bumpChrome() {
      stage.classList.remove('idle-chrome');
      clearTimeout(idleTimer);
      idleTimer = window.setTimeout(() => {
        stage.classList.add('idle-chrome');
      }, 4800);
    }
    bumpChrome();

    // --- Camera & Interaction Controls ---
    const activePointers = new Map();

    canvas.addEventListener('pointerdown', (e) => {
      canvas.setPointerCapture(e.pointerId);
      activePointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
      bumpChrome();

      if (activePointers.size === 1) {
        state.dragging = true;
        state.autoOrbit = false;
        state.lastPtrX = e.clientX;
        state.lastPtrY = e.clientY;
      } else if (activePointers.size === 2) {
        state.dragging = false;
        const pts = [...activePointers.values()];
        state.pinchDist = Math.hypot(pts[1].x - pts[0].x, pts[1].y - pts[0].y);
      }
    });

    canvas.addEventListener('pointermove', (e) => {
      // Interactive studio light shimmer follows pointer softly
      const rect = canvas.getBoundingClientRect();
      state.targetLightShiftX = ((e.clientX - rect.left) / Math.max(1, rect.width)) * 2 - 1;
      state.targetLightShiftY = ((e.clientY - rect.top) / Math.max(1, rect.height)) * 2 - 1;

      if (!activePointers.has(e.pointerId)) return;
      activePointers.set(e.pointerId, { x: e.clientX, y: e.clientY });

      if (activePointers.size === 2) {
        const pts = [...activePointers.values()];
        const dist = Math.hypot(pts[1].x - pts[0].x, pts[1].y - pts[0].y);
        if (state.pinchDist > 0) {
          const ratio = state.pinchDist / Math.max(10, dist);
          state.targetRadius = clamp(state.targetRadius * ratio, 3.1, 11.5);
        }
        state.pinchDist = dist;
        return;
      }

      if (state.dragging) {
        const dx = e.clientX - state.lastPtrX;
        const dy = e.clientY - state.lastPtrY;
        state.lastPtrX = e.clientX;
        state.lastPtrY = e.clientY;
        state.targetYaw -= dx * 0.0072;
        state.targetPitch = clamp(state.targetPitch + dy * 0.0062, -0.58, 1.18);
      }
    });

    function releasePointer(e) {
      activePointers.delete(e.pointerId);
      if (activePointers.size < 2) state.pinchDist = 0;
      if (activePointers.size === 0) {
        state.dragging = false;
      } else if (activePointers.size === 1) {
        const remaining = [...activePointers.values()][0];
        state.lastPtrX = remaining.x;
        state.lastPtrY = remaining.y;
        state.dragging = true;
      }
    }

    canvas.addEventListener('pointerup', releasePointer);
    canvas.addEventListener('pointercancel', releasePointer);

    canvas.addEventListener('wheel', (e) => {
      e.preventDefault();
      bumpChrome();
      const factor = Math.exp(e.deltaY * 0.0011);
      state.targetRadius = clamp(state.targetRadius * factor, 3.1, 11.5);
    }, { passive: false });

    // Double-click smoothly resets view & resumes gentle 3D showcase orbit
    canvas.addEventListener('dblclick', () => {
      state.targetYaw = 0.08;
      state.targetPitch = 0.12;
      state.targetRadius = 8.35;
      state.autoOrbit = !prefersReducedMotion;
    });

    // --- UI Actions ---
    function syncUI() {
      const pct = Math.round(state.timeline * 100);
      if (!state.scrubbing) {
        bloomRange.value = String(Math.round(state.timeline * 1000));
      }
      bloomReadout.textContent = `${pct}%`;

      btnPause.textContent = state.userPaused ? 'play' : 'pause';
      btnPause.setAttribute('aria-label', state.userPaused ? 'Play animation' : 'Pause animation');
      paletteValue.textContent = Botany.PALETTES[state.paletteIdx].name;
      densityValue.textContent = DENSITY_PRESETS[state.densityIdx].name;
      modeValue.textContent = VIEW_MODES[state.viewModeIdx];
    }

    function replayBloom() {
      bumpChrome();
      state.timeline = 0.0;
      state.userPaused = false;
      state.autoOrbit = !prefersReducedMotion;
      state.targetYaw = -0.34;
      state.targetPitch = 0.20;
      state.targetRadius = 8.95;
      syncUI();
      ensureLoopRunning();
    }

    function togglePause() {
      bumpChrome();
      state.userPaused = !state.userPaused;
      syncUI();
      if (!state.userPaused) ensureLoopRunning();
    }

    function setPalette(idx) {
      bumpChrome();
      state.paletteIdx = ((idx % Botany.PALETTES.length) + Botany.PALETTES.length) % Botany.PALETTES.length;
      syncUI();
      renderOnceIfPaused();
    }

    function cycleDensity() {
      bumpChrome();
      state.densityIdx = (state.densityIdx + 1) % DENSITY_PRESETS.length;
      resize();
      syncUI();
      renderOnceIfPaused();
    }

    function cycleMode() {
      bumpChrome();
      state.viewModeIdx = (state.viewModeIdx + 1) % VIEW_MODES.length;
      syncUI();
      renderOnceIfPaused();
    }

    btnReplay.addEventListener('click', replayBloom);
    btnPause.addEventListener('click', togglePause);
    btnPalette.addEventListener('click', () => setPalette(state.paletteIdx + 1));
    btnDensity.addEventListener('click', cycleDensity);
    btnMode.addEventListener('click', cycleMode);

    bloomRange.addEventListener('pointerdown', () => { state.scrubbing = true; });
    bloomRange.addEventListener('input', () => {
      bumpChrome();
      state.timeline = clamp(Number(bloomRange.value) / 1000, 0, 1);
      bloomReadout.textContent = `${Math.round(state.timeline * 100)}%`;
      renderOnceIfPaused();
    });
    const endScrub = () => { state.scrubbing = false; };
    bloomRange.addEventListener('pointerup', endScrub);
    bloomRange.addEventListener('change', endScrub);

    window.addEventListener('keydown', (e) => {
      if (e.target && e.target.tagName === 'INPUT') return;
      const key = e.key.toLowerCase();
      if (key === ' ') {
        e.preventDefault();
        togglePause();
      } else if (key === 'r') {
        replayBloom();
      } else if (key === 'h') {
        stage.classList.toggle('ui-hidden');
      } else if (key === 'g') {
        cycleDensity();
      } else if (key === 'v') {
        cycleMode();
      } else if (key >= '1' && key <= '4') {
        setPalette(Number(key) - 1);
      } else if (e.key === 'ArrowLeft') {
        state.autoOrbit = false;
        state.targetYaw -= 0.18;
      } else if (e.key === 'ArrowRight') {
        state.autoOrbit = false;
        state.targetYaw += 0.18;
      } else if (e.key === 'ArrowUp') {
        state.targetPitch = clamp(state.targetPitch + 0.12, -0.58, 1.18);
      } else if (e.key === 'ArrowDown') {
        state.targetPitch = clamp(state.targetPitch - 0.12, -0.58, 1.18);
      } else if (e.key === '+' || e.key === '=') {
        state.targetRadius = clamp(state.targetRadius * 0.9, 3.1, 11.5);
      } else if (e.key === '-' || e.key === '_') {
        state.targetRadius = clamp(state.targetRadius * 1.12, 3.1, 11.5);
      }
    });

    // React to OS reduced-motion changes live
    reducedMotionQuery.addEventListener('change', (e) => {
      prefersReducedMotion = e.matches;
      if (prefersReducedMotion) {
        state.autoOrbit = false;
        state.timeline = 1.0;
        syncUI();
      }
    });

    // Pause simulation when browser tab is hidden
    document.addEventListener('visibilitychange', () => {
      state.hiddenPaused = document.hidden;
      if (!state.hiddenPaused) ensureLoopRunning();
    });

    // --- Core 3D + GPU ASCII Render Pass ---
    function renderFrame(dt) {
      const windStrength = prefersReducedMotion ? 0.18 : 1.0;

      // Advance choreographed growth -> bud -> bloom timeline
      if (!state.userPaused && !state.scrubbing && state.timeline < 1.0) {
        state.timeline = Math.min(1.0, state.timeline + dt / state.durationSec);
        syncUI();
      }
      if (!state.userPaused) {
        state.simTime += dt;
      }

      // Subtle cinematic opening 3D arc + graceful continuous turntable orbit
      if (state.autoOrbit && !state.userPaused && !state.dragging) {
        if (state.timeline < 0.98) {
          // Graceful sweeping reveal during emergence & bloom that immediately showcases 3D depth!
          const arcT = smoothstep(0.0, 1.0, state.timeline);
          state.targetYaw = lerp(-0.34, 0.24, arcT);
          state.targetPitch = lerp(0.20, 0.12, arcT);
          state.targetRadius = lerp(8.95, 8.35, arcT);
        } else {
          // Serene continuous 3D orbit after full bloom
          state.targetYaw += dt * 0.13;
        }
      }

      // Silky camera & lighting damping
      const damp = 1.0 - Math.exp(-dt * 8.5);
      state.yaw = lerp(state.yaw, state.targetYaw, damp);
      state.pitch = lerp(state.pitch, state.targetPitch, damp);
      state.radius = lerp(state.radius, state.targetRadius, damp);
      state.lightShiftX = lerp(state.lightShiftX, state.targetLightShiftX, damp * 0.6);
      state.lightShiftY = lerp(state.lightShiftY, state.targetLightShiftY, damp * 0.6);

      // Compute camera eye position on sphere
      const cosP = Math.cos(state.pitch);
      const eye = [
        state.target[0] + state.radius * cosP * Math.sin(state.yaw),
        state.target[1] + state.radius * Math.sin(state.pitch),
        state.target[2] + state.radius * cosP * Math.cos(state.yaw),
      ];

      // Adaptive framing for narrow portrait viewports so the full 3D bouquet fits cleanly
      const aspect = canvasW / Math.max(1, canvasH);
      const portraitZoomBoost = aspect < 0.85 ? (0.85 / Math.max(0.45, aspect)) : 1.0;
      const effEye = [
        state.target[0] + (eye[0] - state.target[0]) * portraitZoomBoost,
        state.target[1] + (eye[1] - state.target[1]) * portraitZoomBoost,
        state.target[2] + (eye[2] - state.target[2]) * portraitZoomBoost,
      ];

      mat4Perspective(state.projMat, (37.5 * Math.PI) / 180, aspect, 0.15, 40.0);
      mat4LookAt(state.viewMat, effEye, state.target, [0, 1, 0]);

      // Studio botanical lighting (rotates gently with camera + interactive pointer shift so petals gleam everywhere!)
      const camRight = [Math.cos(state.yaw), 0, -Math.sin(state.yaw)];
      const camFwd = [Math.sin(state.yaw), 0, Math.cos(state.yaw)];
      const lx = -0.52 + state.lightShiftX * 0.45;
      const ly = 0.78 - state.lightShiftY * 0.25;
      const keyLightDir = Botany.norm([
        camRight[0] * lx + camFwd[0] * 0.68,
        ly,
        camRight[2] * lx + camFwd[2] * 0.68,
      ]);
      const rimLightDir = Botany.norm([
        camRight[0] * 0.62 - camFwd[0] * 0.74,
        0.58,
        camRight[2] * 0.62 - camFwd[2] * 0.74,
      ]);

      const palette = Botany.PALETTES[state.paletteIdx];
      const prog = state.timeline;
      const tNow = state.simTime;

      // =====================================================================
      // PASS 1: Render True 3D Botanical Scene into MRT Framebuffer
      // =====================================================================
      gl.bindFramebuffer(gl.FRAMEBUFFER, fbo);
      gl.viewport(0, 0, canvasW, canvasH);
      gl.clearBufferfv(gl.COLOR, 0, [0, 0, 0, 0]);
      gl.clearBufferfv(gl.COLOR, 1, [0.5, 0.5, 1.0, 0.0]);
      gl.clearBufferfi(gl.DEPTH_STENCIL, 0, 1.0, 0);

      gl.enable(gl.DEPTH_TEST);
      gl.depthFunc(gl.LESS);
      gl.depthMask(true);
      gl.disable(gl.BLEND);
      gl.disable(gl.CULL_FACE);

      // --- 1A. Stems (3D Cubic Bezier Growth) ---
      gl.useProgram(stemProg);
      gl.bindVertexArray(stemVAO);
      gl.uniformMatrix4fv(uStem.uView, false, state.viewMat);
      gl.uniformMatrix4fv(uStem.uProj, false, state.projMat);
      gl.uniform1f(uStem.uTime, tNow);
      gl.uniform1f(uStem.uWindStrength, windStrength);
      gl.uniform3fv(uStem.uFoliageBase, palette.foliageTint);
      gl.uniform3fv(uStem.uFoliageTip, palette.foliageTip);
      gl.uniform3fv(uStem.uKeyLightDir, keyLightDir);
      gl.uniform3fv(uStem.uRimLightDir, rimLightDir);
      gl.uniform3fv(uStem.uCameraPos, effEye);

      for (let i = 0; i < arrangement.stems.length; i++) {
        const s = arrangement.stems[i];
        const g = smoothstep(s.growStart, s.growEnd, prog);
        stemGrows[i] = g;
        if (g <= 0.002) continue;

        gl.uniform3fv(uStem.uP0, s.p0);
        gl.uniform3fv(uStem.uP1, s.p1);
        gl.uniform3fv(uStem.uP2, s.p2);
        gl.uniform3fv(uStem.uP3, s.p3);
        gl.uniform2f(uStem.uRadii, s.baseRadius, s.tipRadius);
        gl.uniform1f(uStem.uGrow, g);
        gl.uniform1f(uStem.uShade, s.shade);

        gl.drawElements(gl.TRIANGLES, stemGeo.indices.length, gl.UNSIGNED_SHORT, 0);
      }

      // --- 1B. Cauline & Basal Lanceolate Leaves ---
      gl.useProgram(leafProg);
      gl.bindVertexArray(leafVAO);
      gl.uniformMatrix4fv(uLeaf.uView, false, state.viewMat);
      gl.uniformMatrix4fv(uLeaf.uProj, false, state.projMat);
      gl.uniform1f(uLeaf.uTime, tNow);
      gl.uniform1f(uLeaf.uWindStrength, windStrength);
      gl.uniform3fv(uLeaf.uFoliageBase, palette.foliageTint);
      gl.uniform3fv(uLeaf.uFoliageTip, palette.foliageTip);
      gl.uniform3fv(uLeaf.uKeyLightDir, keyLightDir);
      gl.uniform3fv(uLeaf.uRimLightDir, rimLightDir);
      gl.uniform3fv(uLeaf.uCameraPos, effEye);

      for (let i = 0; i < arrangement.leaves.length; i++) {
        const lf = arrangement.leaves[i];
        const g = smoothstep(lf.growStart, lf.growEnd, prog);
        if (g <= 0.003) continue;

        let rootPos;
        if (lf.isBasal) {
          rootPos = lf.rootPos;
        } else {
          // Weld leaf root to exact animated wind-displaced node on its parent stem
          const basePt = Botany.evalBezier(lf.p0, lf.p1, lf.p2, lf.p3, lf.tAttach);
          const windOffset = Botany.evalWindDisplacement(basePt, tNow, windStrength);
          rootPos = Botany.add(basePt, windOffset);
        }

        gl.uniform3fv(uLeaf.uRootPos, rootPos);
        gl.uniform4f(uLeaf.uParams, lf.azimuth, lf.pitch, lf.arch, lf.twist);
        gl.uniform4f(uLeaf.uDims, lf.length, lf.width, g, lf.phase);
        gl.uniform1f(uLeaf.uShade, lf.shade);

        gl.drawElements(gl.TRIANGLES, leafGeo.indices.length, gl.UNSIGNED_SHORT, 0);
      }

      // --- 1C. Lily Corollas & Floral Organs ---
      let activeFlowerCount = 0;
      for (let i = 0; i < arrangement.flowers.length; i++) {
        const fl = arrangement.flowers[i];
        const stem = arrangement.stems[fl.stemId];
        const sGrow = stemGrows[fl.stemId];
        if (sGrow < 0.72) continue;

        const budGrow = smoothstep(0.72, 1.0, sGrow);
        const bloomRaw = smoothstep(fl.bloomStart, fl.bloomStart + fl.bloomDur, prog);
        const bloomVal = bloomRaw * fl.maxBloom;

        const baseTip = Botany.evalBezier(stem.p0, stem.p1, stem.p2, stem.p3, sGrow);
        const basePrev = Botany.evalBezier(stem.p0, stem.p1, stem.p2, stem.p3, Math.max(0.01, sGrow - 0.03));
        const tipW = Botany.add(baseTip, Botany.evalWindDisplacement(baseTip, tNow, windStrength));
        const prevW = Botany.add(basePrev, Botany.evalWindDisplacement(basePrev, tNow, windStrength));
        const stemTan = Botany.norm([tipW[0] - prevW[0], tipW[1] - prevW[1], tipW[2] - prevW[2]]);

        const slot = flowerPool[activeFlowerCount++];
        slot.fl = fl;
        slot.budGrow = budGrow;
        slot.bloomVal = bloomVal;
        slot.cultivar = Botany.CULTIVARS[palette.mapping[i % palette.mapping.length]];
        Botany.buildFlowerHeadMatrix(slot.mat, tipW, stemTan, fl.facing, fl.roll, bloomVal, fl.scale);
      }

      // Draw 6-tepal corollas
      gl.useProgram(flowerProg);
      gl.bindVertexArray(corollaVAO);
      gl.uniformMatrix4fv(uFlower.uView, false, state.viewMat);
      gl.uniformMatrix4fv(uFlower.uProj, false, state.projMat);
      gl.uniform1f(uFlower.uTime, tNow);
      gl.uniform1f(uFlower.uWindStrength, windStrength);
      gl.uniform3fv(uFlower.uKeyLightDir, keyLightDir);
      gl.uniform3fv(uFlower.uRimLightDir, rimLightDir);
      gl.uniform3fv(uFlower.uCameraPos, effEye);

      for (let i = 0; i < activeFlowerCount; i++) {
        const fs = flowerPool[i];
        gl.uniformMatrix4fv(uFlower.uHeadMatrix, false, fs.mat);
        gl.uniform1f(uFlower.uBloom, fs.bloomVal);
        gl.uniform1f(uFlower.uBudGrow, fs.budGrow);
        gl.uniform1f(uFlower.uReflex, fs.cultivar.reflex);
        gl.uniform1f(uFlower.uSeed, fs.fl.seed);
        gl.uniform3fv(uFlower.uColThroat, fs.cultivar.throat);
        gl.uniform3fv(uFlower.uColMid, fs.cultivar.mid);
        gl.uniform3fv(uFlower.uColEdge, fs.cultivar.edge);
        gl.uniform3fv(uFlower.uColSpot, fs.cultivar.spot);
        gl.uniform1f(uFlower.uSpotDensity, fs.cultivar.spotDensity);

        gl.drawElements(gl.TRIANGLES, corollaGeo.indices.length, gl.UNSIGNED_SHORT, 0);
      }

      // Draw floral organs (receptacles, 6 stamens, 6 bilobed anthers, pistil, 3-lobed stigma)
      gl.useProgram(organProg);
      gl.bindVertexArray(organVAO);
      gl.uniformMatrix4fv(uOrgan.uView, false, state.viewMat);
      gl.uniformMatrix4fv(uOrgan.uProj, false, state.projMat);
      gl.uniform1f(uOrgan.uTime, tNow);
      gl.uniform1f(uOrgan.uWindStrength, windStrength);
      gl.uniform3fv(uOrgan.uFoliageBase, palette.foliageTint);
      gl.uniform3fv(uOrgan.uKeyLightDir, keyLightDir);
      gl.uniform3fv(uOrgan.uRimLightDir, rimLightDir);
      gl.uniform3fv(uOrgan.uCameraPos, effEye);

      for (let i = 0; i < activeFlowerCount; i++) {
        const fs = flowerPool[i];
        gl.uniformMatrix4fv(uOrgan.uHeadMatrix, false, fs.mat);
        gl.uniform1f(uOrgan.uBloom, fs.bloomVal);
        gl.uniform1f(uOrgan.uBudGrow, fs.budGrow);
        gl.uniform1f(uOrgan.uSeed, fs.fl.seed);
        gl.uniform3fv(uOrgan.uColThroat, fs.cultivar.throat);
        gl.uniform3fv(uOrgan.uColMid, fs.cultivar.mid);
        gl.uniform3fv(uOrgan.uColAnther, fs.cultivar.anther);

        gl.drawElements(gl.TRIANGLES, organGeo.indices.length, gl.UNSIGNED_SHORT, 0);
      }

      // --- 1D. 3D Floating Pollen Motes & Starlight (emerge once blooms unfurl!) ---
      const particleFade = smoothstep(0.46, 0.90, prog);
      if (particleFade > 0.01) {
        gl.useProgram(particleProg);
        gl.bindVertexArray(particleVAO);
        gl.drawBuffers([gl.COLOR_ATTACHMENT0]);
        gl.enable(gl.BLEND);
        gl.blendFunc(gl.ONE, gl.ONE);
        gl.depthMask(false);
        gl.uniformMatrix4fv(uParticle.uView, false, state.viewMat);
        gl.uniformMatrix4fv(uParticle.uProj, false, state.projMat);
        gl.uniform1f(uParticle.uTime, tNow);
        gl.uniform1f(uParticle.uParticleFade, particleFade);
        gl.uniform1f(uParticle.uCellSizePx, Math.min(cellPxW, cellPxH));

        gl.drawArrays(gl.POINTS, 0, pollenData.count);
        gl.disable(gl.BLEND);
        gl.depthMask(true);
        gl.drawBuffers([gl.COLOR_ATTACHMENT0, gl.COLOR_ATTACHMENT1]);
      }

      // =====================================================================
      // PASS 2: Edge-Aware GPU ASCII Post-Process to Screen
      // =====================================================================
      gl.bindFramebuffer(gl.FRAMEBUFFER, null);
      gl.viewport(0, 0, canvasW, canvasH);
      gl.disable(gl.DEPTH_TEST);

      gl.useProgram(asciiProg);
      gl.bindVertexArray(quadVAO);

      gl.activeTexture(gl.TEXTURE0);
      gl.bindTexture(gl.TEXTURE_2D, colorTex);
      gl.uniform1i(uAscii.uColorTex, 0);

      gl.activeTexture(gl.TEXTURE1);
      gl.bindTexture(gl.TEXTURE_2D, metaTex);
      gl.uniform1i(uAscii.uMetaTex, 1);

      gl.activeTexture(gl.TEXTURE2);
      gl.bindTexture(gl.TEXTURE_2D, atlasTex);
      gl.uniform1i(uAscii.uAtlasTex, 2);

      gl.uniform2f(uAscii.uResolution, canvasW, canvasH);
      gl.uniform2f(uAscii.uCellSize, cellPxW, cellPxH);
      gl.uniform1f(uAscii.uRampCount, RAMP_GLYPHS.length);
      gl.uniform1f(uAscii.uEdgeCount, EDGE_GLYPHS.length);
      gl.uniform1i(uAscii.uViewMode, state.viewModeIdx);

      gl.drawArrays(gl.TRIANGLES, 0, 3);
      gl.bindVertexArray(null);
    }

    // --- Animation Loop Management ---
    let rafId = 0;
    let lastTs = 0;

    function tick(ts) {
      rafId = 0;
      if (state.hiddenPaused) return;

      const dt = lastTs ? Math.min(0.05, (ts - lastTs) * 0.001) : 1 / 60;
      lastTs = ts;

      renderFrame(dt);

      // Keep running for smooth camera damping even while paused if camera is still settling
      const camMoving =
        state.dragging ||
        Math.abs(state.yaw - state.targetYaw) > 0.0005 ||
        Math.abs(state.pitch - state.targetPitch) > 0.0005 ||
        Math.abs(state.radius - state.targetRadius) > 0.002 ||
        Math.abs(state.lightShiftX - state.targetLightShiftX) > 0.002;

      if (!state.userPaused || camMoving) {
        rafId = requestAnimationFrame(tick);
      } else {
        lastTs = 0;
      }
    }

    function ensureLoopRunning() {
      if (!rafId && !state.hiddenPaused) {
        lastTs = 0;
        rafId = requestAnimationFrame(tick);
      }
    }

    function renderOnceIfPaused() {
      if (!state.hiddenPaused) {
        renderFrame(0.0);
      }
    }

    // Wake loop briefly whenever user moves mouse / drags while paused so camera stays responsive
    canvas.addEventListener('pointerdown', ensureLoopRunning);
    canvas.addEventListener('wheel', ensureLoopRunning, { passive: true });
    window.addEventListener('keydown', ensureLoopRunning);

    syncUI();
    ensureLoopRunning();
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', init);
  } else {
    init();
  }
})();
