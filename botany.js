(() => {
  'use strict';

  const TAU = Math.PI * 2;

  // Deterministic Mulberry32 PRNG
  function createRng(seed) {
    let s = seed >>> 0;
    return () => {
      s = (s + 0x6D2B79F5) >>> 0;
      let t = Math.imul(s ^ (s >>> 15), 1 | s);
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }

  function add(a, b) { return [a[0] + b[0], a[1] + b[1], a[2] + b[2]]; }
  function sub(a, b) { return [a[0] - b[0], a[1] - b[1], a[2] - b[2]]; }
  function scale(a, s) { return [a[0] * s, a[1] * s, a[2] * s]; }
  function len(a) { return Math.hypot(a[0], a[1], a[2]); }
  function norm(a) {
    const l = len(a) || 1;
    return [a[0] / l, a[1] / l, a[2] / l];
  }
  function mix3(a, b, t) {
    return [
      a[0] + (b[0] - a[0]) * t,
      a[1] + (b[1] - a[1]) * t,
      a[2] + (b[2] - a[2]) * t,
    ];
  }
  function cross(a, b) {
    return [
      a[1] * b[2] - a[2] * b[1],
      a[2] * b[0] - a[0] * b[2],
      a[0] * b[1] - a[1] * b[0],
    ];
  }

  function evalBezier(p0, p1, p2, p3, t) {
    const u = 1 - t;
    const uu = u * u;
    const tt = t * t;
    const uuu = uu * u;
    const ttt = tt * t;
    return [
      uuu * p0[0] + 3 * uu * t * p1[0] + 3 * u * tt * p2[0] + ttt * p3[0],
      uuu * p0[1] + 3 * uu * t * p1[1] + 3 * u * tt * p2[1] + ttt * p3[1],
      uuu * p0[2] + 3 * uu * t * p1[2] + 3 * u * tt * p2[2] + ttt * p3[2],
    ];
  }

  // Matches evalWind in shaders.js so flower heads and cauline leaves stay anchored to stems
  function evalWindDisplacement(pos, time, windStrength) {
    const h = Math.max(0, (pos[1] + 0.35) * 0.24);
    const flex = h * h;
    const wx =
      Math.sin(time * 0.92 + pos[0] * 0.85 + pos[2] * 0.65) * 0.085 +
      Math.sin(time * 1.67 + pos[1] * 1.15 - pos[0] * 0.4) * 0.028;
    const wz =
      Math.cos(time * 0.78 + pos[2] * 0.9 - pos[0] * 0.55) * 0.072 +
      Math.sin(time * 1.43 + pos[1] * 0.95 + pos[2] * 0.5) * 0.024;
    const wy = -0.02 * (wx * wx + wz * wz) * 14.0;
    return [
      wx * flex * windStrength,
      wy * flex * windStrength,
      wz * flex * windStrength,
    ];
  }

  // Botanical cultivar definitions tuned for contrast against #020305
  const CULTIVARS = {
    stargazer: {
      throat: [0.58, 0.94, 0.26],
      mid:    [0.92, 0.08, 0.44],
      edge:   [1.00, 0.93, 0.96],
      spot:   [0.32, 0.01, 0.12],
      anther: [0.88, 0.30, 0.05],
      spotDensity: 0.95,
      reflex: 0.88,
    },
    casablanca: {
      throat: [0.52, 0.88, 0.24],
      mid:    [0.88, 0.90, 0.88],
      edge:   [1.00, 1.00, 0.98],
      spot:   [0.54, 0.64, 0.40],
      anther: [0.90, 0.34, 0.06],
      spotDensity: 0.22,
      reflex: 0.92,
    },
    sorbonne: {
      throat: [0.64, 0.92, 0.34],
      mid:    [0.96, 0.26, 0.62],
      edge:   [1.00, 0.82, 0.90],
      spot:   [0.42, 0.03, 0.20],
      anther: [0.88, 0.32, 0.06],
      spotDensity: 0.82,
      reflex: 0.82,
    },
    saffron: {
      throat: [0.74, 0.96, 0.20],
      mid:    [0.98, 0.68, 0.08],
      edge:   [1.00, 0.90, 0.42],
      spot:   [0.44, 0.12, 0.02],
      anther: [0.82, 0.22, 0.04],
      spotDensity: 0.78,
      reflex: 0.76,
    },
    coral: {
      throat: [0.98, 0.84, 0.18],
      mid:    [0.96, 0.28, 0.10],
      edge:   [1.00, 0.62, 0.32],
      spot:   [0.28, 0.03, 0.02],
      anther: [0.78, 0.18, 0.04],
      spotDensity: 0.96,
      reflex: 0.88,
    },
    ruby: {
      throat: [0.76, 0.90, 0.24],
      mid:    [0.84, 0.06, 0.12],
      edge:   [0.98, 0.26, 0.30],
      spot:   [0.20, 0.01, 0.04],
      anther: [0.92, 0.38, 0.06],
      spotDensity: 0.72,
      reflex: 0.80,
    },
    blushWhite: {
      throat: [0.60, 0.90, 0.28],
      mid:    [0.98, 0.72, 0.80],
      edge:   [1.00, 0.96, 0.98],
      spot:   [0.52, 0.12, 0.24],
      anther: [0.88, 0.32, 0.06],
      spotDensity: 0.48,
      reflex: 0.85,
    },
    moonlit: {
      throat: [0.46, 0.82, 0.60],
      mid:    [0.72, 0.82, 0.88],
      edge:   [0.96, 0.98, 1.00],
      spot:   [0.32, 0.44, 0.54],
      anther: [0.82, 0.74, 0.48],
      spotDensity: 0.42,
      reflex: 0.88,
    },
    silverJade: {
      throat: [0.36, 0.76, 0.50],
      mid:    [0.56, 0.72, 0.78],
      edge:   [0.88, 0.94, 0.96],
      spot:   [0.24, 0.38, 0.44],
      anther: [0.86, 0.76, 0.48],
      spotDensity: 0.52,
      reflex: 0.84,
    },
  };

  const PALETTES = [
    {
      name: 'heirloom',
      foliageTint: [0.24, 0.64, 0.28],
      foliageTip:  [0.50, 0.84, 0.36],
      mapping: [
        'stargazer', 'ruby', 'sorbonne', 'casablanca',
        'saffron', 'coral', 'saffron', 'stargazer',
        'casablanca', 'sorbonne', 'ruby', 'saffron',
        'ruby', 'stargazer', 'sorbonne', 'saffron', 'casablanca', 'coral',
      ],
    },
    {
      name: 'casablanca',
      foliageTint: [0.18, 0.56, 0.26],
      foliageTip:  [0.44, 0.78, 0.36],
      mapping: [
        'casablanca', 'casablanca', 'blushWhite', 'casablanca',
        'casablanca', 'blushWhite', 'casablanca', 'casablanca',
        'casablanca', 'blushWhite', 'casablanca', 'casablanca',
        'casablanca', 'blushWhite', 'casablanca', 'casablanca', 'casablanca', 'blushWhite',
      ],
    },
    {
      name: 'stargazer',
      foliageTint: [0.20, 0.58, 0.26],
      foliageTip:  [0.46, 0.78, 0.34],
      mapping: [
        'stargazer', 'ruby', 'sorbonne', 'stargazer',
        'blushWhite', 'stargazer', 'sorbonne', 'ruby',
        'stargazer', 'sorbonne', 'stargazer', 'blushWhite',
        'stargazer', 'ruby', 'sorbonne', 'stargazer', 'blushWhite', 'stargazer',
      ],
    },
    {
      name: 'nocturne',
      foliageTint: [0.22, 0.44, 0.38],
      foliageTip:  [0.44, 0.66, 0.58],
      mapping: [
        'moonlit', 'silverJade', 'moonlit', 'moonlit',
        'silverJade', 'moonlit', 'moonlit', 'silverJade',
        'moonlit', 'silverJade', 'moonlit', 'moonlit',
        'silverJade', 'moonlit', 'silverJade', 'moonlit', 'moonlit', 'silverJade',
      ],
    },
  ];

  // 3D bouquet arrangement: 12 full-blooming Oriental/Asiatic lilies + 6 framing buds
  function buildBouquetArrangement() {
    const rng = createRng(20261127);

    const flowerSpecs = [
      // Center-front and mid crown
      { tip: [ 0.04, 2.52,  0.86], dir: [ 0.05, 0.20,  0.98], scale: 0.96, roll:  0.20, growStart: 0.00, growEnd: 0.28, bloomStart: 0.30, bloomDur: 0.34, maxBloom: 1.00 },
      { tip: [-0.05, 3.68,  0.26], dir: [-0.04, 0.36,  0.93], scale: 0.92, roll: -0.32, growStart: 0.02, growEnd: 0.34, bloomStart: 0.36, bloomDur: 0.35, maxBloom: 1.00 },
      { tip: [-1.06, 2.26,  0.64], dir: [-0.66, 0.18,  0.73], scale: 0.92, roll:  0.42, growStart: 0.01, growEnd: 0.30, bloomStart: 0.33, bloomDur: 0.34, maxBloom: 1.00 },
      { tip: [ 1.08, 2.30,  0.58], dir: [ 0.68, 0.16,  0.71], scale: 0.90, roll: -0.26, growStart: 0.02, growEnd: 0.31, bloomStart: 0.35, bloomDur: 0.34, maxBloom: 1.00 },

      // Lower-front skirt
      { tip: [-0.44, 1.54,  0.98], dir: [-0.26, 0.06,  0.96], scale: 0.84, roll:  0.55, growStart: 0.00, growEnd: 0.25, bloomStart: 0.27, bloomDur: 0.34, maxBloom: 1.00 },
      { tip: [ 0.64, 1.52,  0.90], dir: [ 0.48, 0.04,  0.88], scale: 0.82, roll: -0.48, growStart: 0.03, growEnd: 0.27, bloomStart: 0.38, bloomDur: 0.34, maxBloom: 1.00 },

      // Upper left and right wings
      { tip: [-0.98, 3.30,  0.08], dir: [-0.74, 0.32,  0.59], scale: 0.86, roll:  0.12, growStart: 0.04, growEnd: 0.35, bloomStart: 0.40, bloomDur: 0.35, maxBloom: 1.00 },
      { tip: [ 1.00, 3.26,  0.06], dir: [ 0.76, 0.30,  0.58], scale: 0.85, roll: -0.15, growStart: 0.04, growEnd: 0.35, bloomStart: 0.42, bloomDur: 0.35, maxBloom: 1.00 },

      // Rear hemisphere
      { tip: [-0.94, 2.52, -0.78], dir: [-0.68, 0.26, -0.68], scale: 0.88, roll:  0.28, growStart: 0.02, growEnd: 0.32, bloomStart: 0.35, bloomDur: 0.34, maxBloom: 1.00 },
      { tip: [ 0.94, 2.56, -0.76], dir: [ 0.70, 0.24, -0.67], scale: 0.86, roll: -0.36, growStart: 0.03, growEnd: 0.33, bloomStart: 0.37, bloomDur: 0.34, maxBloom: 1.00 },
      { tip: [ 0.02, 2.96, -1.00], dir: [ 0.02, 0.28, -0.96], scale: 0.92, roll:  0.08, growStart: 0.02, growEnd: 0.34, bloomStart: 0.34, bloomDur: 0.35, maxBloom: 1.00 },
      { tip: [-0.08, 1.78, -0.94], dir: [-0.08, 0.10, -0.99], scale: 0.82, roll: -0.22, growStart: 0.01, growEnd: 0.28, bloomStart: 0.39, bloomDur: 0.34, maxBloom: 1.00 },

      // Rising buds and partially opening young lilies
      { tip: [-0.42, 4.34, -0.06], dir: [-0.24, 0.93,  0.26], scale: 0.72, roll:  0.20, growStart: 0.06, growEnd: 0.38, bloomStart: 0.46, bloomDur: 0.32, maxBloom: 0.08, isBud: true },
      { tip: [ 0.46, 4.24, -0.12], dir: [ 0.28, 0.90,  0.32], scale: 0.72, roll: -0.40, growStart: 0.07, growEnd: 0.39, bloomStart: 0.48, bloomDur: 0.34, maxBloom: 0.26, isBud: true },
      { tip: [-1.32, 3.74, -0.22], dir: [-0.62, 0.72,  0.32], scale: 0.70, roll:  0.65, growStart: 0.06, growEnd: 0.38, bloomStart: 0.47, bloomDur: 0.35, maxBloom: 0.42, isBud: true },
      { tip: [ 1.32, 3.68, -0.18], dir: [ 0.64, 0.70,  0.32], scale: 0.70, roll: -0.55, growStart: 0.07, growEnd: 0.39, bloomStart: 0.50, bloomDur: 0.32, maxBloom: 0.12, isBud: true },
      { tip: [ 0.04, 4.18, -0.68], dir: [ 0.04, 0.80, -0.60], scale: 0.72, roll:  0.10, growStart: 0.07, growEnd: 0.39, bloomStart: 0.48, bloomDur: 0.34, maxBloom: 0.30, isBud: true },
      { tip: [-1.38, 2.80,  0.16], dir: [-0.82, 0.44,  0.36], scale: 0.68, roll:  0.30, growStart: 0.05, growEnd: 0.36, bloomStart: 0.46, bloomDur: 0.36, maxBloom: 0.48, isBud: true },
    ];

    const stems = [];
    const flowers = [];
    const leaves = [];

    flowerSpecs.forEach((spec, idx) => {
      const tip = spec.tip;
      const facing = norm(spec.dir);

      const baseAngle = Math.atan2(tip[2], tip[0]) + (rng() - 0.5) * 0.28;
      const baseRadius = 0.05 + rng() * 0.14;
      const p0 = [
        Math.cos(baseAngle) * baseRadius,
        -0.38 - rng() * 0.08,
        Math.sin(baseAngle) * baseRadius,
      ];

      const midHeight = p0[1] + (tip[1] - p0[1]) * (0.42 + rng() * 0.08);
      const p1 = [
        p0[0] + (tip[0] - p0[0]) * 0.30 + (rng() - 0.5) * 0.12,
        midHeight,
        p0[2] + (tip[2] - p0[2]) * 0.30 + (rng() - 0.5) * 0.12,
      ];

      const approach = norm(mix3([0, 1, 0], facing, spec.isBud ? 0.42 : 0.56));
      const pedicelPull = (spec.isBud ? 0.58 : 0.72) * (0.9 + rng() * 0.2);
      const p2 = sub(tip, scale(approach, pedicelPull));

      stems.push({
        p0, p1, p2, p3: tip,
        baseRadius: spec.isBud ? 0.028 : 0.036 + spec.scale * 0.008,
        tipRadius: spec.isBud ? 0.014 : 0.019,
        growStart: spec.growStart,
        growEnd: spec.growEnd,
        shade: 0.82 + rng() * 0.34,
      });

      flowers.push({
        stemId: idx,
        facing,
        scale: spec.scale,
        roll: spec.roll,
        bloomStart: spec.bloomStart,
        bloomDur: spec.bloomDur,
        maxBloom: spec.maxBloom,
        seed: rng() * 100.0,
      });

      // Spiral cauline lanceolate leaves along the stem
      const leafCount = spec.isBud ? 3 : 4;
      const goldenAngle = 2.39996323;
      const azimuthBase = rng() * TAU;

      for (let li = 0; li < leafCount; li++) {
        const tAttach = 0.20 + (li / leafCount) * 0.52 + rng() * 0.05;
        const posOnStem = evalBezier(p0, p1, p2, tip, tAttach);
        const az = azimuthBase + li * goldenAngle + (rng() - 0.5) * 0.3;

        const radialOut = norm([posOnStem[0] + Math.cos(az) * 0.65, 0, posOnStem[2] + Math.sin(az) * 0.65]);
        const finalAz = Math.atan2(radialOut[2], radialOut[0]);

        const heightFrac = Math.min(1, Math.max(0, (posOnStem[1] + 0.2) / 3.8));
        const leafLen = (0.98 - heightFrac * 0.36) * (0.88 + rng() * 0.28);
        const leafWid = leafLen * (0.17 + rng() * 0.045);

        leaves.push({
          tAttach,
          p0, p1, p2, p3: tip,
          growStart: spec.growStart + (spec.growEnd - spec.growStart) * (tAttach * 0.85),
          growEnd: spec.growStart + (spec.growEnd - spec.growStart) * Math.min(1.0, tAttach * 0.85 + 0.26),
          azimuth: finalAz,
          pitch: 0.42 + heightFrac * 0.22 + (rng() - 0.5) * 0.16,
          arch: 0.58 + rng() * 0.45,
          length: leafLen,
          width: leafWid,
          twist: (rng() - 0.5) * 0.55,
          shade: 0.76 + rng() * 0.44,
          phase: rng() * TAU,
          isBasal: false,
        });
      }
    });

    // Basal arching foliage framing the lower stem bundle
    const basalCount = 26;
    for (let bi = 0; bi < basalCount; bi++) {
      const ring = bi < 12 ? 0 : 1;
      const az = (bi / basalCount) * TAU + (rng() - 0.5) * 0.26;
      const rBase = 0.06 + ring * 0.10 + rng() * 0.08;
      const root = [
        Math.cos(az) * rBase,
        -0.36 + rng() * 0.18,
        Math.sin(az) * rBase,
      ];

      leaves.push({
        rootPos: root,
        growStart: rng() * 0.07,
        growEnd: 0.18 + rng() * 0.14,
        azimuth: az,
        pitch: ring === 0 ? 0.20 + rng() * 0.28 : 0.42 + rng() * 0.38,
        arch: 0.62 + rng() * 0.62,
        length: ring === 0 ? 1.55 + rng() * 0.72 : 1.05 + rng() * 0.58,
        width: 0.13 + rng() * 0.055,
        twist: (rng() - 0.5) * 0.50,
        shade: 0.72 + rng() * 0.48,
        phase: rng() * TAU,
        isBasal: true,
      });
    }

    return { stems, flowers, leaves };
  }

  // --- Parametric Mesh Builders ---

  // 1. Unit Stem Tube Mesh: attributes = [angle, tAlong]
  function buildStemTubeGeometry(radialSegs = 8, lengthSegs = 32) {
    const verts = [];
    const indices = [];

    for (let j = 0; j <= lengthSegs; j++) {
      const t = j / lengthSegs;
      for (let i = 0; i <= radialSegs; i++) {
        const ang = (i / radialSegs) * TAU;
        verts.push(ang, t);
      }
    }

    const stride = radialSegs + 1;
    for (let j = 0; j < lengthSegs; j++) {
      for (let i = 0; i < radialSegs; i++) {
        const a = j * stride + i;
        const b = a + 1;
        const c = (j + 1) * stride + i;
        const d = c + 1;
        indices.push(a, c, b, b, c, d);
      }
    }

    return {
      vertices: new Float32Array(verts),
      indices: new Uint16Array(indices),
    };
  }

  // 2. Unit Lanceolate Leaf Grid: attributes = [u (-1..1), v (0..1)]
  function buildLeafGridGeometry(uSegs = 6, vSegs = 14) {
    const verts = [];
    const indices = [];

    for (let j = 0; j <= vSegs; j++) {
      const v = j / vSegs;
      for (let i = 0; i <= uSegs; i++) {
        const u = (i / uSegs) * 2 - 1;
        verts.push(u, v);
      }
    }

    const stride = uSegs + 1;
    for (let j = 0; j < vSegs; j++) {
      for (let i = 0; i < uSegs; i++) {
        const a = j * stride + i;
        const b = a + 1;
        const c = (j + 1) * stride + i;
        const d = c + 1;
        indices.push(a, b, c, b, d, c);
      }
    }

    return {
      vertices: new Float32Array(verts),
      indices: new Uint16Array(indices),
    };
  }

  // 3. 6-Tepal Lily Corolla Mesh (3 outer sepals + 3 inner petals in 1 VAO)
  // Attributes per vertex: [u (-1..1), v (0..1), tepalIndex (0..5), isInner (0 or 1)]
  function buildCorollaGeometry(uSegs = 14, vSegs = 22) {
    const verts = [];
    const indices = [];
    const stride = uSegs + 1;
    const vertsPerTepal = (vSegs + 1) * stride;

    for (let t = 0; t < 6; t++) {
      const isInner = t % 2 === 1 ? 1.0 : 0.0;
      const baseVertex = t * vertsPerTepal;

      for (let j = 0; j <= vSegs; j++) {
        const v = j / vSegs;
        for (let i = 0; i <= uSegs; i++) {
          const u = (i / uSegs) * 2 - 1;
          verts.push(u, v, t, isInner);
        }
      }

      // CCW winding faces inward (+N_inward) so gl_FrontFacing corresponds to the inner petal surface
      for (let j = 0; j < vSegs; j++) {
        for (let i = 0; i < uSegs; i++) {
          const a = baseVertex + j * stride + i;
          const b = a + 1;
          const c = baseVertex + (j + 1) * stride + i;
          const d = c + 1;
          indices.push(a, b, c, b, d, c);
        }
      }
    }

    return {
      vertices: new Float32Array(verts),
      indices: new Uint16Array(indices),
    };
  }

  // 4. Complete Floral Organs Mesh (Receptacle + 6 Curved Stamens + 6 Versatile Anthers + Central Pistil + 3-Lobed Stigma)
  // Attributes per vertex:
  //   aOrganPos (vec3): local coordinates (for filaments/pistil: (angle, v, radius); for anthers/stigma/receptacle: unit shape coords)
  //   aOrganMeta (vec4): (partType, organIndex, paramA, paramB)
  //     partType 0 = green receptacle / calyx cup
  //     partType 1 = stamen filament tube (organIndex 0..5)
  //     partType 2 = versatile bilobed anther capsule (organIndex 0..5)
  //     partType 3 = central pistil style tube
  //     partType 4 = 3-lobed stigma head
  function buildFloralOrgansGeometry() {
    const pos = [];
    const meta = [];
    const indices = [];

    function pushVert(x, y, z, pType, oIdx, pA, pB) {
      const idx = pos.length / 3;
      pos.push(x, y, z);
      meta.push(pType, oIdx, pA, pB);
      return idx;
    }

    // Helper: append an indexed parametric grid
    function appendGrid(uSegs, vSegs, genVertex, flipWinding = false) {
      const base = pos.length / 3;
      const stride = uSegs + 1;
      for (let j = 0; j <= vSegs; j++) {
        const v = j / vSegs;
        for (let i = 0; i <= uSegs; i++) {
          const u = i / uSegs;
          genVertex(u, v);
        }
      }
      for (let j = 0; j < vSegs; j++) {
        for (let i = 0; i < uSegs; i++) {
          const a = base + j * stride + i;
          const b = a + 1;
          const c = base + (j + 1) * stride + i;
          const d = c + 1;
          if (flipWinding) {
            indices.push(a, c, b, b, c, d);
          } else {
            indices.push(a, b, c, b, d, c);
          }
        }
      }
    }

    // Part 0: Green Receptacle / Calyx Collar (y from -0.09 to +0.06)
    appendGrid(10, 6, (u, v) => {
      const ang = u * TAU;
      const y = -0.09 + v * 0.15;
      const r = 0.022 + 0.048 * Math.sin(v * Math.PI * 0.72);
      pushVert(Math.cos(ang) * r, y, Math.sin(ang) * r, 0, 0, u, v);
    }, true);

    // Parts 1 & 2: 6 Curved Stamen Filaments + 6 Versatile Bilobed Anthers
    for (let s = 0; s < 6; s++) {
      // Filament tube: x = radialAngle, y = vAlong (0..1), z = radius
      appendGrid(6, 12, (u, v) => {
        const ang = u * TAU;
        const rad = 0.0155 * (1.0 - 0.42 * v);
        pushVert(ang, v, rad, 1, s, u, v);
      }, true);

      // Versatile Bilobed Anther Capsule (mounted crosswise at filament tip!)
      // Local capsule space: X = along anther length (-1..1), Y/Z = pinched bilobed cross section
      appendGrid(10, 10, (u, v) => {
        const phi = u * TAU;
        const theta = v * Math.PI;
        // Elongated curved bean/pillow with central pollen groove (two lobes!)
        const along = -Math.cos(theta); // -1..1
        const sinT = Math.sin(theta);
        const bilobe = 1.0 - 0.22 * Math.abs(Math.sin(phi)); // subtle pollen-sac waist
        const ax = along * 0.115;
        const ay = Math.sin(phi) * sinT * 0.036 * bilobe + (1.0 - along * along) * 0.016;
        const az = Math.cos(phi) * sinT * 0.028 * bilobe;
        pushVert(ax, ay, az, 2, s, along * 0.5 + 0.5, Math.sin(phi) * 0.5 + 0.5);
      }, false);
    }

    // Part 3: Central Pistil Style (longer, gracefully curved)
    appendGrid(7, 14, (u, v) => {
      const ang = u * TAU;
      const rad = 0.021 * (1.0 - 0.18 * v) + 0.012 * Math.pow(v, 5.0);
      pushVert(ang, v, rad, 3, 0, u, v);
    }, true);

    // Part 4: 3-Lobed Stigma Head (3 velvety lobes at pistil tip)
    for (let lobe = 0; lobe < 3; lobe++) {
      const lobeAng = (lobe / 3) * TAU;
      const ox = Math.cos(lobeAng) * 0.026;
      const oz = Math.sin(lobeAng) * 0.026;
      appendGrid(8, 6, (u, v) => {
        const phi = u * TAU;
        const theta = v * Math.PI;
        const sinT = Math.sin(theta);
        const sx = ox + Math.cos(phi) * sinT * 0.028;
        const sy = Math.cos(theta) * 0.024;
        const sz = oz + Math.sin(phi) * sinT * 0.028;
        pushVert(sx, sy, sz, 4, lobe, u, v);
      }, false);
    }

    return {
      positions: new Float32Array(pos),
      meta: new Float32Array(meta),
      indices: new Uint16Array(indices),
    };
  }

  // 5. Floating 3D Pollen Motes / Starlight Particles
  function buildPollenParticles(count = 260) {
    const rng = createRng(991177);
    const data = new Float32Array(count * 8); // pos(3), phase(1), speed(1), radius(1), tint(2)

    for (let i = 0; i < count; i++) {
      const isOuter = i >= count * 0.45;
      const ang = rng() * TAU;
      const r = isOuter
        ? 1.55 + Math.pow(rng(), 0.72) * 2.55
        : 0.42 + rng() * 1.45;
      const y = isOuter
        ? 0.25 + rng() * 4.95
        : 1.05 + rng() * 3.45;

      const base = i * 8;
      data[base + 0] = Math.cos(ang) * r;
      data[base + 1] = y;
      data[base + 2] = Math.sin(ang) * r;
      data[base + 3] = rng() * TAU;             // shimmer phase
      data[base + 4] = 0.28 + rng() * 0.55;     // gentle drift speed
      data[base + 5] = isOuter ? (0.45 + rng() * 0.55) : (0.65 + rng() * 0.65); // intensity/size
      data[base + 6] = rng();                   // color warmth selector
      data[base + 7] = isOuter ? 1.0 : 0.0;     // outer starfield vs inner golden pollen
    }

    return { data, count };
  }

  // Orthonormal 4x4 basis matrix for a flower head anchored to its animated stem tip
  function buildFlowerHeadMatrix(out, tipPos, stemTangent, targetFacing, roll, bloom, scaleVal) {
    const liftT = Math.min(1, Math.max(0, bloom * 1.15));
    const smoothLift = liftT * liftT * (3 - 2 * liftT);
    const axisY = norm(mix3(norm(mix3(stemTangent, targetFacing, 0.45)), targetFacing, smoothLift));

    const ref = Math.abs(axisY[1]) > 0.92 ? [0, 0, 1] : [0, 1, 0];
    const axisX = norm(cross(ref, axisY));
    const axisZ = cross(axisX, axisY);

    const c = Math.cos(roll);
    const s = Math.sin(roll);
    const rx = [
      axisX[0] * c + axisZ[0] * s,
      axisX[1] * c + axisZ[1] * s,
      axisX[2] * c + axisZ[2] * s,
    ];
    const rz = [
      -axisX[0] * s + axisZ[0] * c,
      -axisX[1] * s + axisZ[1] * c,
      -axisX[2] * s + axisZ[2] * c,
    ];

    out[0]  = rx[0] * scaleVal;    out[1]  = rx[1] * scaleVal;    out[2]  = rx[2] * scaleVal;    out[3]  = 0;
    out[4]  = axisY[0] * scaleVal; out[5]  = axisY[1] * scaleVal; out[6]  = axisY[2] * scaleVal; out[7]  = 0;
    out[8]  = rz[0] * scaleVal;    out[9]  = rz[1] * scaleVal;    out[10] = rz[2] * scaleVal;    out[11] = 0;
    out[12] = tipPos[0];           out[13] = tipPos[1];           out[14] = tipPos[2];           out[15] = 1;
    return out;
  }

  window.LiliesBotany = {
    CULTIVARS,
    PALETTES,
    evalBezier,
    evalWindDisplacement,
    buildBouquetArrangement,
    buildStemTubeGeometry,
    buildLeafGridGeometry,
    buildCorollaGeometry,
    buildFloralOrgansGeometry,
    buildPollenParticles,
    buildFlowerHeadMatrix,
    add,
    norm,
  };
})();
