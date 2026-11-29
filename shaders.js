(() => {
  'use strict';

  const COMMON_WIND_GLSL = /* glsl */ `
    vec3 evalWind(vec3 pos, float time, float strength) {
      float h = max(0.0, (pos.y + 0.35) * 0.24);
      float flex = h * h;
      float wx =
        sin(time * 0.92 + pos.x * 0.85 + pos.z * 0.65) * 0.085 +
        sin(time * 1.67 + pos.y * 1.15 - pos.x * 0.40) * 0.028;
      float wz =
        cos(time * 0.78 + pos.z * 0.90 - pos.x * 0.55) * 0.072 +
        sin(time * 1.43 + pos.y * 0.95 + pos.z * 0.50) * 0.024;
      float wy = -0.02 * (wx * wx + wz * wz) * 14.0;
      return vec3(wx, wy, wz) * (flex * strength);
    }
  `;

  const COMMON_LIGHTING_GLSL = /* glsl */ `
    uniform vec3 uKeyLightDir;
    uniform vec3 uRimLightDir;
    uniform vec3 uCameraPos;

    float encodeLinearDepth(float viewZ) {
      return clamp((-viewZ - 1.6) / 11.5, 0.0, 1.0);
    }

    vec3 shadeBotanical(
      vec3 baseColor,
      vec3 worldPos,
      vec3 N,
      float sssWeight,
      float specStrength,
      float shininess,
      float ao,
      vec3 sssTint
    ) {
      vec3 V = normalize(uCameraPos - worldPos);
      vec3 L1 = normalize(uKeyLightDir);
      vec3 L2 = normalize(uRimLightDir);

      // Sculptural macro-botanical lighting:
      // 1) Directional 3/4 key light for strong 3D form modeling
      float diff1 = smoothstep(-0.18, 1.0, dot(N, L1));
      // 2) Soft camera-axis botanical macro ring-fill (lights open blooms smoothly from any orbit angle
      //    while curving edges turn naturally into shadow!)
      float macroFill = pow(max(dot(N, V), 0.0), 1.35) * 0.48;
      // 3) Cool-warm rim light for 3D silhouette lift
      float diff2 = max(dot(N, L2), 0.0) * 0.42;

      // Subsurface scattering (transmitted warm glow on thin backlit margins)
      vec3 backDir1 = normalize(-L1 + N * 0.42);
      vec3 backDir2 = normalize(-L2 + N * 0.35);
      float sss1 = pow(clamp(dot(V, backDir1), 0.0, 1.0), 2.8) * 0.42;
      float sss2 = pow(clamp(dot(V, backDir2), 0.0, 1.0), 2.4) * 0.58;
      vec3 sss = sssTint * (sss1 + sss2) * sssWeight;

      // Crisp Blinn-Phong waxy highlight along curved ridges & midribs
      vec3 H1 = normalize(L1 + V);
      float spec1 = pow(max(dot(N, H1), 0.0), shininess) * specStrength;

      // Velvety botanical Fresnel rim tracing curled petal edges in 3D space
      float fresnel = pow(1.0 - max(dot(N, V), 0.0), 3.0);
      vec3 rimGlow = mix(baseColor, vec3(1.0), 0.25) * fresnel * (0.24 + 0.38 * diff2);

      // Controlled hemisphere ambient so throats & overlaps keep crisp chiaroscuro depth
      float hemi = N.y * 0.5 + 0.5;
      vec3 ambient = mix(vec3(0.08, 0.09, 0.10), vec3(0.16, 0.17, 0.19), hemi) * baseColor;

      vec3 direct = baseColor * (
        diff1 * vec3(1.12, 1.08, 1.02) +
        macroFill * vec3(1.00, 0.99, 0.98) +
        diff2 * vec3(0.36, 0.42, 0.50)
      );

      vec3 color = (ambient + direct + sss + rimGlow) * ao + vec3(1.0, 0.98, 0.94) * spec1 * ao;
      return color;
    }
  `;

  // =========================================================================
  // 1. STEM SHADER (True 3D Cubic Bezier Growth + Parallel Frame + Wind)
  // =========================================================================
  const STEM_VS = /* glsl */ `#version 300 es
    precision highp float;

    layout(location = 0) in vec2 aTube; // (angle, tAlong 0..1)

    uniform mat4 uView;
    uniform mat4 uProj;
    uniform vec3 uP0;
    uniform vec3 uP1;
    uniform vec3 uP2;
    uniform vec3 uP3;
    uniform vec2 uRadii; // (baseRadius, tipRadius)
    uniform float uGrow;
    uniform float uTime;
    uniform float uWindStrength;
    uniform float uShade;

    out vec3 vWorldPos;
    out vec3 vNormal;
    out vec3 vViewPos;
    out vec2 vUV;
    out float vShade;

    ${COMMON_WIND_GLSL}

    vec3 evalBezier(float t) {
      float u = 1.0 - t;
      return u*u*u*uP0 + 3.0*u*u*t*uP1 + 3.0*u*t*t*uP2 + t*t*t*uP3;
    }

    vec3 evalBezierTan(float t) {
      float u = 1.0 - t;
      vec3 d = 3.0*u*u*(uP1 - uP0) + 6.0*u*t*(uP2 - uP1) + 3.0*t*t*(uP3 - uP2);
      return normalize(d + vec3(0.0, 1e-4, 0.0));
    }

    void main() {
      float angle = aTube.x;
      float tRaw = aTube.y;
      float t = tRaw * max(uGrow, 0.001);

      vec3 center = evalBezier(t);
      vec3 tanDir = evalBezierTan(t);

      // Apply wind & finite-difference tangent adjustment
      vec3 w0 = evalWind(center, uTime, uWindStrength);
      vec3 cNext = evalBezier(min(1.0, t + 0.015));
      vec3 wNext = evalWind(cNext, uTime, uWindStrength);
      vec3 movedCenter = center + w0;
      vec3 movedTan = normalize((cNext + wNext) - movedCenter + tanDir * 1e-3);

      // Orthonormal frame along stem
      vec3 ref = abs(movedTan.y) > 0.95 ? vec3(0.0, 0.0, 1.0) : vec3(0.0, 1.0, 0.0);
      vec3 right = normalize(cross(ref, movedTan));
      vec3 fwd = cross(movedTan, right);

      float tipTaper = smoothstep(1.0, 0.92, tRaw);
      float rad = mix(uRadii.x, uRadii.y, t) * (0.25 + 0.75 * tipTaper) * smoothstep(0.0, 0.06, uGrow);
      vec3 radialN = cos(angle) * right + sin(angle) * fwd;

      vec3 worldPos = movedCenter + radialN * rad;
      vec4 viewPos = uView * vec4(worldPos, 1.0);

      vWorldPos = worldPos;
      vNormal = normalize(radialN);
      vViewPos = viewPos.xyz;
      vUV = vec2(angle / 6.2831853, t);
      vShade = uShade;

      gl_Position = uProj * viewPos;
    }
  `;

  const STEM_FS = /* glsl */ `#version 300 es
    precision highp float;

    in vec3 vWorldPos;
    in vec3 vNormal;
    in vec3 vViewPos;
    in vec2 vUV;
    in float vShade;

    uniform mat4 uView;
    uniform vec3 uFoliageBase;
    uniform vec3 uFoliageTip;

    layout(location = 0) out vec4 fragColor;
    layout(location = 1) out vec4 fragMeta;

    ${COMMON_LIGHTING_GLSL}

    void main() {
      vec3 N = normalize(vNormal);
      float striation = 0.92 + 0.08 * sin(vUV.x * 50.265);
      vec3 albedo = mix(uFoliageBase * 0.76, uFoliageTip * 0.88, smoothstep(0.05, 0.92, vUV.y));
      albedo *= vShade * striation;

      float ao = mix(0.55, 1.0, smoothstep(0.0, 0.35, vUV.y));
      vec3 lit = shadeBotanical(albedo, vWorldPos, N, 0.35, 0.28, 36.0, ao, albedo * 1.15);

      vec3 viewN = normalize(mat3(uView) * N);
      fragColor = vec4(lit, 1.0);
      fragMeta = vec4(viewN.xy * 0.5 + 0.5, encodeLinearDepth(vViewPos.z), 0.20);
    }
  `;

  // =========================================================================
  // 2. LANCEOLATE LEAF SHADER (True 3D V-Folded, Arching, Unfurling Lily Leaves)
  // =========================================================================
  const LEAF_VS = /* glsl */ `#version 300 es
    precision highp float;

    layout(location = 0) in vec2 aLeafUV; // u (-1..1), v (0..1)

    uniform mat4 uView;
    uniform mat4 uProj;
    uniform vec3 uRootPos;
    uniform vec4 uParams;   // (azimuth, pitch, arch, twist)
    uniform vec4 uDims;     // (length, width, grow, phase)
    uniform float uTime;
    uniform float uWindStrength;
    uniform float uShade;

    out vec3 vWorldPos;
    out vec3 vNormal;
    out vec3 vViewPos;
    out vec2 vUV;
    out float vShade;

    ${COMMON_WIND_GLSL}

    vec3 evalLeafLocal(float u, float v, float grow) {
      float len = uDims.x * grow;
      float wid = uDims.y * smoothstep(0.0, 0.45, grow);
      float pitch = mix(0.10, uParams.y, smoothstep(0.0, 1.0, grow));
      float arch = uParams.z * smoothstep(0.12, 1.0, grow);
      float twist = uParams.w * v * grow;

      // Authentic lanceolate Lilium leaf contour: narrow base, broad lower-mid, acuminate sharp point
      float vShape = pow(sin(pow(clamp(v, 0.0001, 0.9999), 0.68) * 3.14159265), 0.85);
      float halfW = wid * (0.14 * (1.0 - v) * smoothstep(0.0, 0.12, v) + vShape);

      // Centerline graceful parabolic arch upward then drooping gently with gravity
      float s = v * len;
      float pitchRad = pitch + arch * v * 1.05;
      // Analytical approximation of arched centerline
      float r = s * sin(pitch + arch * v * 0.52);
      float y = s * cos(pitch + arch * v * 0.52);

      // Transverse V-fold trough & subtle midrib ridge
      float absU = abs(u);
      float lateral = u * halfW;
      float vFold = (pow(absU, 1.55) * 0.22 - exp(-u * u * 30.0) * 0.05) * halfW;

      // Apply slight longitudinal botanical twist
      float ct = cos(twist);
      float st = sin(twist);
      float lx = lateral * ct - vFold * st;
      float ly = lateral * st + vFold * ct;

      // Map into leaf radial-up frame (r outward along +Z_leaf, y along +Y_leaf, lateral along +X_leaf)
      vec3 normUp = vec3(0.0, sin(pitchRad), -cos(pitchRad));

      // Gentle per-leaf breeze flutter
      float flutter = sin(uTime * 1.85 + uDims.w + v * 2.4) * 0.045 * v * v * uWindStrength * grow;

      vec3 p = vec3(lx, y, r) + normUp * (ly + flutter);
      return p;
    }

    vec3 rotateAzimuth(vec3 p, float az) {
      float ca = cos(az);
      float sa = sin(az);
      // Local +Z points along (cos(az), 0, sin(az)), local +X along (-sin(az), 0, cos(az))
      return vec3(
        p.z * ca - p.x * sa,
        p.y,
        p.z * sa + p.x * ca
      );
    }

    void main() {
      float u = aLeafUV.x;
      float v = aLeafUV.y;
      float grow = max(uDims.z, 0.001);
      float az = uParams.x;

      vec3 pC = evalLeafLocal(u, v, grow);
      float epsU = 0.04;
      float epsV = 0.025;
      float u0 = clamp(u - epsU, -1.0, 1.0);
      float u1 = clamp(u + epsU, -1.0, 1.0);
      float v0 = clamp(v - epsV, 0.0, 1.0);
      float v1 = clamp(v + epsV, 0.0, 1.0);

      vec3 dPdu = evalLeafLocal(u1, v, grow) - evalLeafLocal(u0, v, grow);
      vec3 dPdv = evalLeafLocal(u, v1, grow) - evalLeafLocal(u, v0, grow);
      vec3 localN = normalize(cross(dPdv, dPdu) + vec3(0.0, 1e-4, 0.0));

      vec3 worldOffset = rotateAzimuth(pC, az);
      vec3 worldPos = uRootPos + worldOffset;
      // Add smooth differential wind across leaf length
      vec3 rootWind = evalWind(uRootPos, uTime, uWindStrength);
      vec3 tipWind = evalWind(worldPos, uTime, uWindStrength);
      worldPos += mix(vec3(0.0), tipWind - rootWind, v * 0.85);

      vec3 worldN = normalize(rotateAzimuth(localN, az));
      vec4 viewPos = uView * vec4(worldPos, 1.0);

      vWorldPos = worldPos;
      vNormal = worldN;
      vViewPos = viewPos.xyz;
      vUV = vec2(u, v);
      vShade = uShade;

      gl_Position = uProj * viewPos;
    }
  `;

  const LEAF_FS = /* glsl */ `#version 300 es
    precision highp float;

    in vec3 vWorldPos;
    in vec3 vNormal;
    in vec3 vViewPos;
    in vec2 vUV;
    in float vShade;

    uniform mat4 uView;
    uniform vec3 uFoliageBase;
    uniform vec3 uFoliageTip;

    layout(location = 0) out vec4 fragColor;
    layout(location = 1) out vec4 fragMeta;

    ${COMMON_LIGHTING_GLSL}

    void main() {
      vec3 N = normalize(vNormal);
      if (!gl_FrontFacing) N = -N;

      float absU = abs(vUV.x);
      float v = vUV.y;

      // Parallel monocot lily leaf veins + glowing lighter central midvein
      float veins = 0.91 + 0.09 * cos(absU * 26.0);
      float midvein = exp(-vUV.x * vUV.x * 48.0);
      vec3 albedo = mix(uFoliageBase, uFoliageTip, smoothstep(0.08, 0.92, v));
      albedo = mix(albedo, uFoliageTip * 1.24, midvein * 0.36);
      if (!gl_FrontFacing) albedo *= 0.84;
      albedo *= vShade * veins;

      float ao = mix(0.62, 1.0, smoothstep(0.0, 0.28, v));
      vec3 lit = shadeBotanical(
        albedo,
        vWorldPos,
        N,
        0.58,
        gl_FrontFacing ? 0.38 : 0.14,
        42.0,
        ao,
        uFoliageTip * 1.1
      );

      vec3 viewN = normalize(mat3(uView) * N);
      fragColor = vec4(lit, 1.0);
      fragMeta = vec4(viewN.xy * 0.5 + 0.5, encodeLinearDepth(vViewPos.z), 0.40);
    }
  `;

  // =========================================================================
  // 3. LILY COROLLA SHADER (6-Tepal Analytical Bud -> Reflexed Bloom Kinematics)
  // =========================================================================
  const FLOWER_VS = /* glsl */ `#version 300 es
    precision highp float;

    layout(location = 0) in vec4 aTepal; // (u -1..1, v 0..1, tepalIndex 0..5, isInner 0/1)

    uniform mat4 uView;
    uniform mat4 uProj;
    uniform mat4 uHeadMatrix;
    uniform float uBloom;       // 0 = tight pointed lily bud, 1 = full Oriental reflexed bloom
    uniform float uBudGrow;     // 0..1 bud emergence scale at stem tip
    uniform float uReflex;      // cultivar backward curl intensity
    uniform float uSeed;
    uniform float uTime;
    uniform float uWindStrength;

    out vec3 vWorldPos;
    out vec3 vNormal;
    out vec3 vViewPos;
    out vec4 vPetalData; // (u, v, isInner, localOpen)

    const float PI = 3.14159265359;

    float easeOutCubic(float x) {
      float inv = 1.0 - clamp(x, 0.0, 1.0);
      return 1.0 - inv * inv * inv;
    }

    vec3 evalTepalPoint(float u, float v, float tepalIdx, float isInner, float openAmt) {
      float phi = tepalIdx * (PI / 3.0);
      float eOpen = easeOutCubic(openAmt);

      // Arc-length of tepal elongates naturally as bud swells into full open lily
      float petalLen = mix(0.64, 1.08, eOpen) * mix(0.96, 1.04, isInner);

      // Start radius around receptacle (inner whorl nested cleanly inside outer sepals)
      float r = mix(0.022, 0.015, isInner);
      float s = 0.0;

      float baseOpenAng = mix(0.26, 0.19, isInner);
      float flareOpenAng = mix(1.88, 1.72, isInner) + 0.40 * uReflex;
      float extraTipCurl = 0.36 * uReflex;

      // Arc-length-preserving 10-step midpoint integration from base (0) to v
      const int STEPS = 10;
      float dt = v / float(STEPS);
      float angEnd = 0.0;

      for (int i = 0; i < STEPS; i++) {
        float tm = (float(i) + 0.5) * dt;
        // Exact closed bud angle profile: integral_0^1 sin(0.76 * cos(tm*PI)) dt === 0!
        float budAng = 0.76 * cos(tm * PI) * mix(1.0, 0.90, isInner);

        // Open Oriental lily trumpet-to-reflexed-star angle profile
        float openAng = baseOpenAng + flareOpenAng * pow(tm, 1.26) + extraTipCurl * smoothstep(0.50, 1.0, tm);

        // Progressive base-to-tip unpeeling lag so tips reflex gracefully after the cup opens
        float localOpen = smoothstep(0.0, 1.0, clamp(openAmt * 1.26 - tm * 0.26, 0.0, 1.0));
        float ang = mix(budAng, openAng, easeOutCubic(localOpen));
        angEnd = ang;

        r += sin(ang) * dt * petalLen;
        s += cos(ang) * dt * petalLen;
      }

      // Botanical width silhouette of a Lilium tepal (sleek 6-point star separation!)
      float vClamped = clamp(v, 0.0001, 0.9999);
      float bladeProfile = pow(sin(pow(vClamped, 0.72) * PI), 0.80);
      float maxHalfW = mix(0.242, 0.302, isInner);
      float halfW = (0.014 * (1.0 - v) + bladeProfile * maxHalfW) * mix(0.68, 1.0, eOpen);

      // Local basis vectors for this tepal
      vec3 eR = vec3(cos(phi), 0.0, sin(phi));
      vec3 eS = vec3(0.0, 1.0, 0.0);
      vec3 eW = vec3(-sin(phi), 0.0, cos(phi));

      // Inward-facing centerline normal (points toward flower center / front petal face)
      vec3 nIn = -cos(angEnd) * eR + sin(angEnd) * eS;

      // 1) Closed bud cylindrical wrap (seals the 3-ribbed ovoid bud seamlessly)
      float safeR = max(r, 0.035);
      float wrapPhi = phi + u * (halfW / safeR) * 0.92;
      float budKeel = (1.0 - isInner) * 0.016 * exp(-u * u * 16.0) * sin(v * PI);
      vec3 pBud = vec3(cos(wrapPhi) * (r + budKeel), s, sin(wrapPhi) * (r + budKeel));

      // 2) Open bloom 3D sculptural transverse shaping
      float absU = abs(u);
      float wLat = u * halfW;

      // Concave funnel cupping near throat (v < 0.35), transitioning to voluptuous convex arch across blade
      float throatCup = smoothstep(0.45, 0.05, v) * (u * u) * 0.085;
      float bladeArch = -smoothstep(0.18, 0.60, v) * sin(v * PI) * (u * u) * mix(0.068, 0.088, isInner);

      // Crisp botanical central midrib furrow
      float midFurrow = -0.022 * exp(-u * u * 34.0) * (1.0 - 0.35 * v);

      // Delicate scalloped Oriental ruffled margins along outer edges (especially inner petals!)
      float ruffleMask = pow(absU, 2.0) * sin(v * PI) * smoothstep(0.24, 0.92, openAmt);
      float ruffle =
        (sin(v * 25.0 + tepalIdx * 1.7 + uSeed) * 0.028 +
         sin(v * 13.0 + sign(u) * 0.9 + uSeed * 1.3) * 0.014) *
        ruffleMask * mix(0.65, 1.25, isInner);

      // Subtle living breeze flutter at open petal tips
      float flutter =
        sin(uTime * 1.75 + uSeed + tepalIdx * 1.05 + v * 2.1) *
        0.024 * v * v * openAmt * uWindStrength;

      vec3 pOpen =
        eR * r +
        eS * s +
        eW * wLat +
        nIn * (throatCup + bladeArch + midFurrow + ruffle + flutter);

      // Smoothly transition from cylindrical bud wrap into sculptural open blade
      float wrapBlend = smoothstep(0.02, 0.55, openAmt);
      vec3 p = mix(pBud, pOpen, wrapBlend);

      // Smooth bud emergence scaling at the tip of growing stems
      float emerge = smoothstep(0.0, 1.0, uBudGrow);
      float sc = mix(0.02, 1.0, easeOutCubic(emerge));
      return p * sc;
    }

    void main() {
      float u = aTepal.x;
      float v = aTepal.y;
      float tepalIdx = aTepal.z;
      float isInner = aTepal.w;

      // Natural whorl staggering: outer 3 sepals unpeel slightly ahead of inner 3 petals
      float tepalJitter = sin(uSeed * 2.3 + tepalIdx * 2.1) * 0.04;
      float outerOpen = smoothstep(0.02, 0.80, uBloom + tepalJitter);
      float innerOpen = smoothstep(0.14, 0.96, uBloom + tepalJitter);
      float openAmt = mix(outerOpen, innerOpen, isInner);

      vec3 pLocal = evalTepalPoint(u, v, tepalIdx, isInner, openAmt);

      // Exact analytical 3D normal via central finite differences in parametric space
      float epsU = 0.028;
      float epsV = 0.018;
      float u0 = clamp(u - epsU, -1.0, 1.0);
      float u1 = clamp(u + epsU, -1.0, 1.0);
      float v0 = clamp(v - epsV, 0.002, 0.998);
      float v1 = clamp(v + epsV, 0.002, 0.998);

      vec3 dPdu = evalTepalPoint(u1, v, tepalIdx, isInner, openAmt) - evalTepalPoint(u0, v, tepalIdx, isInner, openAmt);
      vec3 dPdv = evalTepalPoint(u, v1, tepalIdx, isInner, openAmt) - evalTepalPoint(u, v0, tepalIdx, isInner, openAmt);
      vec3 nLocal = normalize(cross(dPdu, dPdv) + vec3(0.0, 1e-5, 0.0));

      vec4 worldPos4 = uHeadMatrix * vec4(pLocal, 1.0);
      vec3 worldN = normalize(mat3(uHeadMatrix) * nLocal);
      vec4 viewPos = uView * worldPos4;

      vWorldPos = worldPos4.xyz;
      vNormal = worldN;
      vViewPos = viewPos.xyz;
      vPetalData = vec4(u, v, isInner, openAmt);

      gl_Position = uProj * viewPos;
    }
  `;

  const FLOWER_FS = /* glsl */ `#version 300 es
    precision highp float;

    in vec3 vWorldPos;
    in vec3 vNormal;
    in vec3 vViewPos;
    in vec4 vPetalData; // (u, v, isInner, openAmt)

    uniform mat4 uView;
    uniform vec3 uColThroat;
    uniform vec3 uColMid;
    uniform vec3 uColEdge;
    uniform vec3 uColSpot;
    uniform float uSpotDensity;
    uniform float uSeed;

    layout(location = 0) out vec4 fragColor;
    layout(location = 1) out vec4 fragMeta;

    ${COMMON_LIGHTING_GLSL}

    // Crisp cellular hash for botanical papillae / freckles
    vec2 hash22(vec2 p) {
      p = vec2(dot(p, vec2(127.1, 311.7)), dot(p, vec2(269.5, 183.3)));
      return fract(sin(p) * 43758.5453);
    }

    float papillaeSpots(vec2 uv, float seed) {
      vec2 p = uv * vec2(11.0, 22.0) + vec2(seed * 3.7, seed * 1.9);
      vec2 i = floor(p);
      vec2 f = fract(p);
      float best = 1.0;

      for (int y = -1; y <= 1; y++) {
        for (int x = -1; x <= 1; x++) {
          vec2 g = vec2(float(x), float(y));
          vec2 rnd = hash22(i + g);
          vec2 diff = g + 0.18 + 0.64 * rnd - f;
          // Elongated slightly along petal length like real lily spots
          diff.x *= 1.35;
          float d = length(diff);
          float spotRad = 0.14 + 0.13 * rnd.x;
          float spot = smoothstep(spotRad, spotRad * 0.35, d) * step(0.32, rnd.y);
          best = min(best, 1.0 - spot);
        }
      }
      return 1.0 - best;
    }

    void main() {
      float u = vPetalData.x;
      float v = vPetalData.y;
      float isInner = vPetalData.z;
      float openAmt = vPetalData.w;
      float absU = abs(u);

      vec3 N = normalize(vNormal);
      if (!gl_FrontFacing) N = -N;

      // 1. Nectar star throat radiating out along central midrib
      float midRibMask = exp(-absU * absU * 14.0);
      float throatMask =
        smoothstep(0.38, 0.04, v) * (0.55 + 0.45 * midRibMask) +
        smoothstep(0.56, 0.14, v) * midRibMask * 0.45;
      throatMask = clamp(throatMask, 0.0, 1.0);

      // 2. Mid-body to crisp outer ruffled margin color transition
      float marginMask = smoothstep(0.64, 0.95, absU) * smoothstep(0.20, 0.52, v);
      float tipMask = smoothstep(0.80, 0.98, v);
      float edgeBlend = clamp(max(marginMask, tipMask * 0.68), 0.0, 1.0);

      vec3 innerAlbedo = mix(uColMid, uColEdge, edgeBlend);
      innerAlbedo = mix(innerAlbedo, uColThroat, throatMask);

      // Crisp bright central midvein streak + subtle fluted shading along midrib
      float midLine = exp(-absU * absU * 75.0) * smoothstep(0.04, 0.22, v) * smoothstep(0.95, 0.52, v);
      float midShade = 1.0 - 0.14 * exp(-pow((absU - 0.14) * 9.0, 2.0)) * smoothstep(0.08, 0.45, v);
      innerAlbedo = mix(innerAlbedo * midShade, mix(uColThroat, uColEdge, 0.50) * 1.12, midLine * 0.38);

      // 3. Authentic monocot longitudinal parallel veins
      float veinWave = cos(absU * 30.0 - v * 2.2);
      float veinFade = smoothstep(0.94, 0.18, absU) * smoothstep(0.06, 0.22, v);
      innerAlbedo *= 1.0 + 0.085 * veinWave * veinFade;

      // 4. Anatomical botanical speckles / raised papillae (bold crisp freckles on inner petal face)
      float spotZone =
        smoothstep(0.11, 0.22, v) *
        smoothstep(0.70, 0.42, v) *
        smoothstep(0.76, 0.18, absU);
      float spotVal = papillaeSpots(vec2(u, v), uSeed + isInner * 7.3) * spotZone * uSpotDensity;
      if (gl_FrontFacing) {
        innerAlbedo = mix(innerAlbedo, uColSpot, spotVal * 0.94);
      }

      // 5. Outer sepal back / closed bud blush coloration
      vec3 budGreen = vec3(0.28, 0.58, 0.24);
      vec3 outerBack = mix(uColMid * 0.78, uColEdge * 0.88, clamp(edgeBlend + 0.18, 0.0, 1.0));
      outerBack = mix(outerBack, budGreen, smoothstep(0.56, 0.04, v) * mix(0.90, 0.42, openAmt));
      outerBack = mix(outerBack, uColEdge * 0.94, exp(-absU * absU * 34.0) * 0.24);

      vec3 albedo = gl_FrontFacing ? innerAlbedo : outerBack;

      // 6. Sculptural trumpet throat Ambient Occlusion (keeps deep cup contrast while letting nectar star glow)
      float throatAO = mix(0.42, 1.0, smoothstep(0.0, 0.36, v));
      float ao = gl_FrontFacing ? throatAO : mix(0.62, 1.0, smoothstep(0.0, 0.36, v));

      // Petal translucency is higher near thin margins & tips
      float thicknessSSS = mix(0.32, 0.80, clamp(edgeBlend + v * 0.42, 0.0, 1.0));
      vec3 sssTint = mix(uColMid, uColEdge, 0.28);

      vec3 lit = shadeBotanical(
        albedo,
        vWorldPos,
        N,
        thicknessSSS,
        gl_FrontFacing ? (0.28 + 0.16 * midLine) : 0.14,
        32.0,
        ao,
        sssTint
      );

      // Delicate luminous glow inside the chartreuse nectar star when open
      if (gl_FrontFacing) {
        lit += uColThroat * throatMask * 0.18 * openAmt * (1.0 - spotVal * 0.6);
      }

      vec3 viewN = normalize(mat3(uView) * N);
      fragColor = vec4(lit, 1.0);
      fragMeta = vec4(viewN.xy * 0.5 + 0.5, encodeLinearDepth(vViewPos.z), 0.60);
    }
  `;

  // =========================================================================
  // 4. FLORAL ORGANS SHADER (Receptacle, 6 Curved Stamens, 6 Anthers, Pistil & 3-Lobed Stigma)
  // =========================================================================
  const ORGAN_VS = /* glsl */ `#version 300 es
    precision highp float;

    layout(location = 0) in vec3 aOrganPos;
    layout(location = 1) in vec4 aOrganMeta; // (partType, organIndex, paramA, paramB)

    uniform mat4 uView;
    uniform mat4 uProj;
    uniform mat4 uHeadMatrix;
    uniform float uBloom;
    uniform float uBudGrow;
    uniform float uSeed;
    uniform float uTime;
    uniform float uWindStrength;

    out vec3 vWorldPos;
    out vec3 vNormal;
    out vec3 vViewPos;
    out vec4 vMeta;

    const float PI = 3.14159265359;

    float easeOutCubic(float x) {
      float inv = 1.0 - clamp(x, 0.0, 1.0);
      return 1.0 - inv * inv * inv;
    }

    // Centerline of stamen filament s (0..5) at parameter v (0..1)
    vec3 evalStamenCurve(float idx, float v, float spread) {
      float phi = (idx + 0.5) * (PI / 3.0);
      float len = mix(0.32, 0.78, spread);
      // Graceful outward flare then slight upturned hook at tip
      float rad = mix(0.02, 0.29, spread) * pow(v, 1.18) * (1.0 - 0.14 * v * v);
      float y = v * len + 0.04 * sin(v * PI) * spread;
      float sway = sin(uTime * 2.1 + uSeed + idx * 1.3) * 0.014 * v * v * spread * uWindStrength;
      return vec3(cos(phi) * (rad + sway), y, sin(phi) * (rad + sway));
    }

    vec3 evalPistilCurve(float v, float spread) {
      float len = mix(0.36, 0.92, spread);
      float sway = sin(uTime * 1.5 + uSeed) * 0.012 * v * v * spread * uWindStrength;
      // Characteristic gentle upward/lateral curve of Lilium style
      float bend = 0.09 * v * v * spread;
      return vec3(bend * 0.7 + sway, v * len, bend * 0.7);
    }

    void main() {
      float pType = aOrganMeta.x;
      float oIdx = aOrganMeta.y;
      float emerge = easeOutCubic(smoothstep(0.0, 1.0, uBudGrow));
      float spread = easeOutCubic(smoothstep(0.22, 0.94, uBloom));

      vec3 pLocal = vec3(0.0);
      vec3 nLocal = vec3(0.0, 1.0, 0.0);

      if (pType < 0.5) {
        // Part 0: Green Receptacle / Calyx Collar
        pLocal = aOrganPos * mix(0.15, 1.0, emerge);
        nLocal = normalize(vec3(aOrganPos.x, 0.15, aOrganPos.z) + vec3(0.0, 1e-4, 0.0));
      } else if (pType < 1.5) {
        // Part 1: Stamen Filament Tube (aOrganPos = (angle, vAlong, radius))
        float ang = aOrganPos.x;
        float v = aOrganPos.y;
        float rad = aOrganPos.z * mix(0.6, 1.0, spread);
        vec3 c0 = evalStamenCurve(oIdx, v, spread);
        vec3 c1 = evalStamenCurve(oIdx, min(1.0, v + 0.03), spread);
        vec3 tanDir = normalize(c1 - c0 + vec3(0.0, 1e-4, 0.0));
        vec3 ref = abs(tanDir.y) > 0.95 ? vec3(0.0, 0.0, 1.0) : vec3(0.0, 1.0, 0.0);
        vec3 right = normalize(cross(ref, tanDir));
        vec3 fwd = cross(tanDir, right);
        nLocal = cos(ang) * right + sin(ang) * fwd;
        pLocal = (c0 + nLocal * rad) * emerge;
      } else if (pType < 2.5) {
        // Part 2: Versatile Bilobed Anther Capsule mounted crosswise at filament tip
        vec3 tip = evalStamenCurve(oIdx, 1.0, spread);
        vec3 prev = evalStamenCurve(oIdx, 0.92, spread);
        vec3 tanDir = normalize(tip - prev + vec3(0.0, 1e-4, 0.0));
        float phi = (oIdx + 0.5) * (PI / 3.0);
        vec3 radial = vec3(cos(phi), 0.0, sin(phi));
        vec3 crossAxis = normalize(cross(tanDir, radial) + vec3(1e-4, 0.0, 0.0));
        vec3 antherUp = normalize(cross(crossAxis, tanDir));

        // Tilt versatile anther slightly tangential/angled like real lily pollen sacs
        float tilt = 0.42 + 0.25 * sin(uSeed + oIdx * 1.9);
        vec3 axX = normalize(crossAxis * cos(tilt) + tanDir * sin(tilt));
        vec3 axY = antherUp;
        vec3 axZ = normalize(cross(axX, axY));

        float aScale = mix(0.32, 1.08, spread) * emerge;
        pLocal = tip * emerge + (axX * aOrganPos.x + axY * aOrganPos.y + axZ * aOrganPos.z) * aScale;
        nLocal = normalize(axX * (aOrganPos.x / 0.115) + axY * (aOrganPos.y / 0.036) + axZ * (aOrganPos.z / 0.028) + vec3(0.0, 1e-4, 0.0));
      } else if (pType < 3.5) {
        // Part 3: Central Pistil Style
        float ang = aOrganPos.x;
        float v = aOrganPos.y;
        float rad = aOrganPos.z;
        vec3 c0 = evalPistilCurve(v, spread);
        vec3 c1 = evalPistilCurve(min(1.0, v + 0.03), spread);
        vec3 tanDir = normalize(c1 - c0 + vec3(0.0, 1e-4, 0.0));
        vec3 ref = abs(tanDir.y) > 0.95 ? vec3(0.0, 0.0, 1.0) : vec3(0.0, 1.0, 0.0);
        vec3 right = normalize(cross(ref, tanDir));
        vec3 fwd = cross(tanDir, right);
        nLocal = cos(ang) * right + sin(ang) * fwd;
        pLocal = (c0 + nLocal * rad) * emerge;
      } else {
        // Part 4: 3-Lobed Stigma Head at Pistil Apex
        vec3 tip = evalPistilCurve(1.0, spread);
        float sScale = mix(0.45, 1.05, spread) * emerge;
        pLocal = tip * emerge + aOrganPos * sScale;
        nLocal = normalize(aOrganPos + vec3(0.0, 0.01, 0.0));
      }

      vec4 worldPos4 = uHeadMatrix * vec4(pLocal, 1.0);
      vec3 worldN = normalize(mat3(uHeadMatrix) * nLocal);
      vec4 viewPos = uView * worldPos4;

      vWorldPos = worldPos4.xyz;
      vNormal = worldN;
      vViewPos = viewPos.xyz;
      vMeta = aOrganMeta;

      gl_Position = uProj * viewPos;
    }
  `;

  const ORGAN_FS = /* glsl */ `#version 300 es
    precision highp float;

    in vec3 vWorldPos;
    in vec3 vNormal;
    in vec3 vViewPos;
    in vec4 vMeta;

    uniform mat4 uView;
    uniform vec3 uFoliageBase;
    uniform vec3 uColThroat;
    uniform vec3 uColMid;
    uniform vec3 uColAnther;

    layout(location = 0) out vec4 fragColor;
    layout(location = 1) out vec4 fragMeta;

    ${COMMON_LIGHTING_GLSL}

    void main() {
      float pType = vMeta.x;
      float paramA = vMeta.z;
      float paramB = vMeta.w;
      vec3 N = normalize(vNormal);
      if (!gl_FrontFacing) N = -N;

      vec3 albedo;
      float matCode = 0.80;
      float sss = 0.35;
      float spec = 0.25;

      if (pType < 0.5) {
        // Green receptacle
        albedo = uFoliageBase * 0.92;
        matCode = 0.20;
      } else if (pType < 1.5) {
        // Slender stamen filament: chartreuse base fading to pale ivory/rose tip
        albedo = mix(uColThroat * 0.95, mix(vec3(0.96, 0.95, 0.90), uColMid, 0.25), smoothstep(0.15, 0.92, paramB));
        matCode = 0.60;
        sss = 0.55;
      } else if (pType < 2.5) {
        // Fuzzy pollen-dusted versatile anther (rich cinnamon-amber-rust!)
        float pollenGrain = 0.86 + 0.14 * sin(paramA * 44.0) * cos(paramB * 36.0);
        albedo = uColAnther * pollenGrain * 1.18;
        matCode = 0.80;
        sss = 0.22;
        spec = 0.12;
      } else if (pType < 3.5) {
        // Central pistil style
        albedo = mix(uColThroat * 0.88, vec3(0.84, 0.92, 0.72), smoothstep(0.2, 0.95, paramB));
        matCode = 0.60;
        sss = 0.50;
      } else {
        // 3-lobed glossy stigma
        albedo = mix(uColThroat * 0.95, vec3(0.92, 0.96, 0.82), 0.45);
        matCode = 0.80;
        spec = 0.52;
      }

      vec3 lit = shadeBotanical(albedo, vWorldPos, N, sss, spec, 28.0, 1.0, albedo);
      if (pType > 1.5 && pType < 2.5) {
        // Slight warm pollen luminance lift so anthers stand out crisply in ASCII!
        lit += uColAnther * 0.18;
      }

      vec3 viewN = normalize(mat3(uView) * N);
      fragColor = vec4(lit, 1.0);
      fragMeta = vec4(viewN.xy * 0.5 + 0.5, encodeLinearDepth(vViewPos.z), matCode);
    }
  `;

  // =========================================================================
  // 5. 3D FLOATING POLLEN MOTES & STARLIGHT SHADER
  // =========================================================================
  const PARTICLE_VS = /* glsl */ `#version 300 es
    precision highp float;

    layout(location = 0) in vec4 aPosPhase; // (x, y, z, phase)
    layout(location = 1) in vec4 aParams;   // (speed, intensity, warmth, isOuter)

    uniform mat4 uView;
    uniform mat4 uProj;
    uniform float uTime;
    uniform float uParticleFade;
    uniform float uCellSizePx;

    out float vAlpha;
    out float vWarmth;
    out float vIsOuter;

    void main() {
      vec3 basePos = aPosPhase.xyz;
      float phase = aPosPhase.w;
      float spd = aParams.x;
      float isOuter = aParams.w;

      vec3 drift = vec3(
        sin(uTime * spd * 0.55 + phase) * 0.24,
        mod(basePos.y + uTime * spd * 0.11 - 0.25, 4.9) + 0.25 - basePos.y,
        cos(uTime * spd * 0.48 + phase * 1.37) * 0.24
      );
      vec3 worldPos = basePos + drift;
      vec4 viewPos = uView * vec4(worldPos, 1.0);

      float twinkle = 0.35 + 0.65 * pow(0.5 + 0.5 * sin(uTime * (0.9 + spd * 0.7) + phase * 3.1), 2.0);
      float heightFade = smoothstep(0.25, 0.95, worldPos.y) * smoothstep(5.15, 4.25, worldPos.y);

      vAlpha = twinkle * heightFade * aParams.y * uParticleFade;
      vWarmth = aParams.z;
      vIsOuter = isOuter;

      gl_Position = uProj * viewPos;
      gl_PointSize = clamp(uCellSizePx * mix(0.85, 0.62, isOuter), 2.5, 11.0);
    }
  `;

  const PARTICLE_FS = /* glsl */ `#version 300 es
    precision highp float;

    in float vAlpha;
    in float vWarmth;
    in float vIsOuter;

    layout(location = 0) out vec4 fragColor;

    void main() {
      vec2 d = gl_PointCoord * 2.0 - 1.0;
      float r2 = dot(d, d);
      if (r2 > 1.0 || vAlpha < 0.04) discard;

      float falloff = exp(-r2 * 2.8);
      vec3 innerPollen = mix(vec3(1.0, 0.90, 0.58), vec3(1.0, 0.78, 0.88), vWarmth);
      vec3 outerStar = mix(vec3(0.76, 0.84, 0.96), vec3(0.96, 0.92, 0.84), vWarmth);
      vec3 col = mix(innerPollen, outerStar, vIsOuter) * (0.78 + 0.62 * vAlpha) * falloff;

      // Additive pass to COLOR_ATTACHMENT0 only so particles do not overwrite geometry metadata
      fragColor = vec4(col, clamp(vAlpha * falloff, 0.0, 1.0));
    }
  `;

  // =========================================================================
  // 6. EDGE-AWARE 3D GPU ASCII COMPOSITOR SHADER
  // =========================================================================
  const QUAD_VS = /* glsl */ `#version 300 es
    precision highp float;
    const vec2 POS[3] = vec2[3](
      vec2(-1.0, -1.0),
      vec2( 3.0, -1.0),
      vec2(-1.0,  3.0)
    );
    out vec2 vUV;
    void main() {
      vec2 p = POS[gl_VertexID];
      vUV = p * 0.5 + 0.5;
      gl_Position = vec4(p, 0.0, 1.0);
    }
  `;

  const ASCII_FS = /* glsl */ `#version 300 es
    precision highp float;

    in vec2 vUV;

    uniform sampler2D uColorTex;
    uniform sampler2D uMetaTex;
    uniform sampler2D uAtlasTex;
    uniform vec2 uResolution;    // physical canvas pixels
    uniform vec2 uCellSize;      // physical pixels per ASCII cell (w, h)
    uniform float uRampCount;    // 16.0 glyphs in row 0
    uniform float uEdgeCount;    // 8.0 directional glyphs in row 1
    uniform int uViewMode;       // 0 = pure ASCII, 1 = hybrid, 2 = botanical 3D

    out vec4 outColor;

    // Sample a single glyph from the 2-row high-DPI monospace atlas
    // row 0 = luminance ramp (0..uRampCount-1)
    // row 1 = directional & spark strokes: 0:'|', 1:'/', 2:'-', 3:'\\', 4:'*', 5:'+'
    float sampleGlyph(float row, float col, vec2 localUV) {
      float cols = max(uRampCount, uEdgeCount);
      // Note: canvas 2D atlas has y=0 at top, WebGL texture has v=0 at bottom unless FLIP_Y
      // We upload atlas with UNPACK_FLIP_Y_WEBGL = false, so top row is v in [0.0, 0.5]
      vec2 cellUV = vec2(
        (col + clamp(localUV.x, 0.02, 0.98)) / cols,
        (row + clamp(1.0 - localUV.y, 0.02, 0.98)) / 2.0
      );
      return texture(uAtlasTex, cellUV).r;
    }

    // Saturation-preserving soft-knee filmic tone curve (preserves jewel-rich botanical hues!)
    vec3 softToneMap(vec3 c) {
      float peak = max(c.r, max(c.g, c.b));
      if (peak < 1e-4) return vec3(0.0);
      float mapped = peak / (1.0 + peak * 0.42);
      return c * (mapped / peak);
    }

    void main() {
      // Pure obsidian studio void (#010203 -> #050709 subtle center glow)
      vec2 centered = (vUV - vec2(0.5, 0.48)) * vec2(uResolution.x / max(uResolution.y, 1.0), 1.0);
      vec3 bg = vec3(0.006, 0.008, 0.011) * exp(-dot(centered, centered) * 1.5);

      if (uViewMode == 2) {
        // Direct 3D Botanical Sculpture view
        vec4 raw = texture(uColorTex, vUV);
        vec3 col = mix(bg, softToneMap(raw.rgb * 1.15), clamp(raw.a, 0.0, 1.0));
        outColor = vec4(col, 1.0);
        return;
      }

      // Compute exact integer cell and local UV inside this ASCII character cell
      vec2 fragPx = gl_FragCoord.xy;
      vec2 cellIdx = floor(fragPx / uCellSize);
      vec2 localUV = fract(fragPx / uCellSize);
      vec2 cellCenterPx = (cellIdx + 0.5) * uCellSize;
      vec2 cellCenterUV = cellCenterPx / uResolution;
      vec2 cellStepUV = uCellSize / uResolution;

      // 3x3 sub-cell super-sampling with coverage-weighted unpremultiplied color recovery
      vec3 rgbSum = vec3(0.0);
      float covSum = 0.0;
      float depthSum = 0.0;
      float geoCovSum = 0.0;
      float bestMat = 0.0;
      float maxLum = 0.0;

      for (int sy = -1; sy <= 1; sy++) {
        for (int sx = -1; sx <= 1; sx++) {
          vec2 tapUV = cellCenterUV + vec2(float(sx), float(sy)) * cellStepUV * 0.30;
          vec4 c = texture(uColorTex, tapUV);
          vec4 m = texture(uMetaTex, tapUV);
          float w = clamp(c.a, 0.0, 1.0);
          rgbSum += c.rgb * w;
          covSum += w;
          if (m.w > 0.08) {
            depthSum += m.z * w;
            geoCovSum += w;
            bestMat = max(bestMat, m.w);
          }
          float lum = dot(c.rgb, vec3(0.299, 0.587, 0.114));
          maxLum = max(maxLum, lum * w);
        }
      }

      float coverage = covSum / 9.0;

      // Soft optical phosphor bloom around bright throats & sunlit petals (jewel-like radiance on obsidian)
      vec3 bloom = vec3(0.0);
      const vec2 B_OFF[6] = vec2[6](
        vec2( 1.6,  0.0), vec2(-1.6,  0.0),
        vec2( 0.0,  1.6), vec2( 0.0, -1.6),
        vec2( 1.9,  1.5), vec2(-1.9, -1.5)
      );
      for (int i = 0; i < 6; i++) {
        vec4 bc = texture(uColorTex, vUV + B_OFF[i] * cellStepUV * 1.45);
        float bl = dot(bc.rgb, vec3(0.299, 0.587, 0.114));
        bloom += bc.rgb * smoothstep(0.28, 1.10, bl) * clamp(bc.a, 0.0, 1.0);
      }
      bloom *= (0.17 / 6.0);

      if (coverage < 0.022) {
        outColor = vec4(bg + bloom, 1.0);
        return;
      }

      // Isolated 3D floating pollen or starlight mote
      if (bestMat < 0.08) {
        float sparkChoice = fract(sin(dot(cellIdx, vec2(12.9898, 78.233))) * 43758.5453);
        float row = (maxLum > 0.35) ? 1.0 : 0.0;
        float glyphCol = (maxLum > 0.35)
          ? (sparkChoice > 0.5 ? 4.0 : 5.0)   // '*' or '+'
          : (sparkChoice > 0.45 ? 1.0 : 3.0); // '.' or ':'
        float mask = sampleGlyph(row, glyphCol, localUV);
        vec3 sparkCol = pow(softToneMap((rgbSum / max(covSum, 1e-4)) * 1.85), vec3(0.75));
        outColor = vec4(bg + bloom + sparkCol * mask * clamp(0.65 + maxLum * 0.9, 0.0, 1.35), 1.0);
        return;
      }

      vec3 vividRGB = rgbSum / max(covSum, 1e-4);
      float avgDepth = depthSum / max(geoCovSum, 1e-4);

      // 3D Neighbor depth & coverage queries for Screen-Space Depth Crevice Occlusion + Stem Stroke Direction
      vec4 mL = texture(uMetaTex, cellCenterUV - vec2(cellStepUV.x, 0.0));
      vec4 mR = texture(uMetaTex, cellCenterUV + vec2(cellStepUV.x, 0.0));
      vec4 mD = texture(uMetaTex, cellCenterUV - vec2(0.0, cellStepUV.y));
      vec4 mU = texture(uMetaTex, cellCenterUV + vec2(0.0, cellStepUV.y));

      float aL = step(0.08, mL.w);
      float aR = step(0.08, mR.w);
      float aD = step(0.08, mD.w);
      float aU = step(0.08, mU.w);

      // Screen-Space 3D Depth Crevice Occlusion:
      // Casts crisp 3D overlap separation onto recessed petals behind foreground petals/lilies!
      float closerCount = 0.0;
      closerCount += step(mL.z + 0.016, avgDepth) * aL;
      closerCount += step(mR.z + 0.016, avgDepth) * aR;
      closerCount += step(mD.z + 0.016, avgDepth) * aD;
      closerCount += step(mU.z + 0.016, avgDepth) * aU;
      float creviceShadow = 1.0 - min(closerCount, 2.0) * 0.20;

      // Subtle 3D atmospheric depth cueing: front hero lilies step boldly forward, rear lilies recede organically
      float depthCue = mix(1.12, 0.68, smoothstep(0.14, 0.72, avgDepth));

      vec3 gradedRGB = softToneMap(vividRGB * 1.56 * depthCue * creviceShadow);

      // Rich jewel-like botanical color vibrancy against obsidian black
      float luma = dot(gradedRGB, vec3(0.299, 0.587, 0.114));
      gradedRGB = clamp(mix(vec3(luma), gradedRGB, 1.20), 0.0, 1.0);

      bool isStem = bestMat > 0.12 && bestMat < 0.30;
      bool isLeaf = bestMat >= 0.30 && bestMat < 0.50;
      bool isAnther = bestMat >= 0.72 && bestMat < 0.90;

      // Directional stroke glyphs on slender stems & narrow arching foliage silhouettes
      vec2 grad = vec2(aR - aL, aU - aD);
      float edgeMag = length(grad);
      bool useEdgeGlyph = (isStem && edgeMag > 0.42) || (isLeaf && edgeMag > 0.85 && coverage < 0.65);

      // Compute full-range perceptual tone (0..1) for ASCII glyph density selection
      // Note: use max-channel blended with luma so deep saturated crimson/ruby petals STILL select expressive
      // mid-to-dense ASCII glyphs (+, *, x, %, #) instead of collapsing into dim dots!
      float peakCh = max(gradedRGB.r, max(gradedRGB.g, gradedRGB.b));
      float perceptualTone = mix(luma, peakCh, 0.52);

      float glyphMask = 0.0;
      float effectiveTone = clamp(perceptualTone, 0.0, 1.0);

      if (useEdgeGlyph && edgeMag > 0.25) {
        float ang = mod(atan(grad.y, grad.x) + 1.5707963 + 3.14159265, 3.14159265);
        float col = 2.0; // '-'
        if (ang > 0.3927 && ang <= 1.1781) col = 1.0;      // '/'
        else if (ang > 1.1781 && ang <= 1.9635) col = 0.0; // '|'
        else if (ang > 1.9635 && ang <= 2.7489) col = 3.0; // '\\'
        glyphMask = sampleGlyph(1.0, col, localUV);
      } else {
        // S-curve contrast across the 16-level ramp: shadows -> .,:;-~ , mid -> +=*x , highlights -> X%#&@
        float tone = pow(clamp(perceptualTone * 1.18, 0.0, 1.0), 0.90);
        effectiveTone = tone * mix(0.32, 1.0, smoothstep(0.04, 0.68, coverage));

        // Fuzzy cinnamon pollen anthers get tactile dense glyphs (*, %, #, @)
        if (isAnther) {
          effectiveTone = clamp(0.54 + effectiveTone * 0.46, 0.0, 1.0);
        }

        // Subtle 2x2 ordered Bayer micro-dither for silky petal shading gradients
        vec2 bayerPos = mod(cellIdx, 2.0);
        float bayer = (bayerPos.x * 2.0 + bayerPos.y * 3.0 - 2.0) * 0.018;
        float idxF = clamp((effectiveTone + bayer) * (uRampCount - 1.0), 1.0, uRampCount - 1.0);
        float rampCol = floor(idxF + 0.5);
        glyphMask = sampleGlyph(0.0, rampCol, localUV);
      }

      // Prevent quadratic double-darkening (sparse glyph fill * dark RGB = invisible):
      // Let glyph shape carry half the shading contrast while lifting ink radiance so EVERY glyph
      // reads with crisp, luminous botanical pigment on pure black!
      vec3 liftedInk = pow(max(gradedRGB, vec3(0.0001)), vec3(0.66));
      vec3 charColor = clamp(liftedInk * (0.80 + 0.42 * effectiveTone), 0.0, 1.15);

      vec3 baseLayer = bg + bloom;
      if (uViewMode == 1) {
        // Hybrid mode: soft shaded 3D botanical silhouette softly visible underneath crisp ASCII
        vec4 rawPix = texture(uColorTex, vUV);
        baseLayer = mix(baseLayer, softToneMap(rawPix.rgb) * 0.34, clamp(rawPix.a, 0.0, 1.0));
      }

      vec3 finalCol = mix(baseLayer, charColor + bloom * 0.35, glyphMask);
      outColor = vec4(finalCol, 1.0);
    }
  `;

  window.LiliesShaders = {
    STEM_VS,
    STEM_FS,
    LEAF_VS,
    LEAF_FS,
    FLOWER_VS,
    FLOWER_FS,
    ORGAN_VS,
    ORGAN_FS,
    PARTICLE_VS,
    PARTICLE_FS,
    QUAD_VS,
    ASCII_FS,
  };
})();
