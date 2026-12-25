/**
 * Lite Retro Pipeline — WebGL Hardware Z-Buffer Lithograph 3D Engine (window.RetroGL3D)
 * Zero dependencies (pure WebGL1). Eliminates Canvas 2D Z-clipping notches and
 * staircase curved shadows.
 *
 * Technique:
 *  1. Depth Pre-Pass renders every solid into the hardware Z-buffer (front solids
 *     cleanly knock out back solids — zero ghostly X-ray overlap).
 *  2. Per-Drum Lithograph Passes keep the locked depth buffer (`LEQUAL`) and draw
 *     each spot ink drum (`grey`, `blue`, `red`, `charcoal`) with per-pixel smooth
 *     3-tone shading + procedural diagonal printlines & Menlo micro-ASCII shadows.
 *  3. Each drum plate composites onto the 2D cotton-paper canvas with `multiply`
 *     and physical per-drum misregistration offset, yielding crisp edge trapping.
 *  4. Planar floor cast shadows (`y = floorY`) draw onto the paper with smooth
 *     ruled printlines / micro-ASCII.
 */
(function (global) {
  "use strict";

  // ── Minimal Vec3 / Mat4 Math ────────────────────────────────────────────────
  function v3Sub(a, b) { return [a[0] - b[0], a[1] - b[1], a[2] - b[2]]; }
  function v3Cross(a, b) {
    return [
      a[1] * b[2] - a[2] * b[1],
      a[2] * b[0] - a[0] * b[2],
      a[0] * b[1] - a[1] * b[0],
    ];
  }
  function v3Dot(a, b) { return a[0] * b[0] + a[1] * b[1] + a[2] * b[2]; }
  function v3Norm(a) {
    const l = Math.hypot(a[0], a[1], a[2]) || 1;
    return [a[0] / l, a[1] / l, a[2] / l];
  }

  function m4Identity() {
    return new Float32Array([1,0,0,0, 0,1,0,0, 0,0,1,0, 0,0,0,1]);
  }

  function m4Mul(a, b) {
    const o = new Float32Array(16);
    for (let c = 0; c < 4; c++) {
      for (let r = 0; r < 4; r++) {
        o[c * 4 + r] =
          a[0 * 4 + r] * b[c * 4 + 0] +
          a[1 * 4 + r] * b[c * 4 + 1] +
          a[2 * 4 + r] * b[c * 4 + 2] +
          a[3 * 4 + r] * b[c * 4 + 3];
      }
    }
    return o;
  }

  function m4Perspective(fovDeg, aspect, near, far) {
    const f = 1 / Math.tan((fovDeg * Math.PI) / 360);
    const nf = 1 / (near - far);
    return new Float32Array([
      f / aspect, 0, 0, 0,
      0, f, 0, 0,
      0, 0, (far + near) * nf, -1,
      0, 0, 2 * far * near * nf, 0,
    ]);
  }

  function m4LookAt(eye, target, up) {
    const z = v3Norm(v3Sub(eye, target));
    const x = v3Norm(v3Cross(up || [0, 1, 0], z));
    const y = v3Cross(z, x);
    return new Float32Array([
      x[0], y[0], z[0], 0,
      x[1], y[1], z[1], 0,
      x[2], y[2], z[2], 0,
      -v3Dot(x, eye), -v3Dot(y, eye), -v3Dot(z, eye), 1,
    ]);
  }

  function m4TRS(pos, rot, scale) {
    const tx = pos ? pos[0] : 0, ty = pos ? pos[1] : 0, tz = pos ? pos[2] : 0;
    const rx = rot ? rot[0] : 0, ry = rot ? rot[1] : 0, rz = rot ? rot[2] : 0;
    let sx = 1, sy = 1, sz = 1;
    if (typeof scale === "number") { sx = sy = sz = scale; }
    else if (Array.isArray(scale)) { sx = scale[0]; sy = scale[1]; sz = scale[2]; }

    const cx = Math.cos(rx), sxr = Math.sin(rx);
    const cy = Math.cos(ry), syr = Math.sin(ry);
    const cz = Math.cos(rz), szr = Math.sin(rz);

    const r00 = cz * cy;
    const r01 = cz * syr * sxr - szr * cx;
    const r02 = cz * syr * cx + szr * sxr;
    const r10 = szr * cy;
    const r11 = szr * syr * sxr + cz * cx;
    const r12 = szr * syr * cx - cz * sxr;
    const r20 = -syr;
    const r21 = cy * sxr;
    const r22 = cy * cx;

    return new Float32Array([
      r00 * sx, r10 * sx, r20 * sx, 0,
      r01 * sy, r11 * sy, r21 * sy, 0,
      r02 * sz, r12 * sz, r22 * sz, 0,
      tx, ty, tz, 1,
    ]);
  }

  function m4AlignVel(pos, vel, scale) {
    const fwd = v3Norm(vel);
    const worldUp = Math.abs(fwd[1]) > 0.94 ? [1, 0, 0] : [0, 1, 0];
    const right = v3Norm(v3Cross(worldUp, fwd));
    const up = v3Cross(fwd, right);
    const s = scale || 1;
    return new Float32Array([
      right[0] * s, right[1] * s, right[2] * s, 0,
      up[0] * s,    up[1] * s,    up[2] * s,    0,
      fwd[0] * s,   fwd[1] * s,   fwd[2] * s,   0,
      pos[0],       pos[1],       pos[2],       1,
    ]);
  }

  function m4ShadowPlane(lightDir, floorY) {
    const L = v3Norm(lightDir);
    const ly = Math.max(0.28, L[1]);
    const fy = floorY || 0;
    const kx = -L[0] / ly;
    const kz = -L[2] / ly;
    return new Float32Array([
      1,  0, 0, 0,
      kx, 0, kz, 0,
      0,  0, 1, 0,
      -kx * fy, fy + 0.015, -kz * fy, 1,
    ]);
  }

  // ── Procedural Solid Geometry Builders (smooth normals, lineless) ───────────
  function makeSphere(radius, latSegs, lonSegs) {
    const r = radius || 1, lat = latSegs || 28, lon = lonSegs || 44;
    const pos = [], nrm = [], idx = [];
    for (let j = 0; j <= lat; j++) {
      const th = (j / lat) * Math.PI;
      const st = Math.sin(th), ct = Math.cos(th);
      for (let i = 0; i <= lon; i++) {
        const ph = (i / lon) * Math.PI * 2;
        const nx = st * Math.cos(ph), ny = ct, nz = st * Math.sin(ph);
        pos.push(nx * r, ny * r, nz * r);
        nrm.push(nx, ny, nz);
      }
    }
    for (let j = 0; j < lat; j++) {
      for (let i = 0; i < lon; i++) {
        const a = j * (lon + 1) + i;
        const b = a + lon + 1;
        idx.push(a, b, a + 1, b, b + 1, a + 1);
      }
    }
    return { pos: new Float32Array(pos), nrm: new Float32Array(nrm), idx: new Uint16Array(idx) };
  }

  function makeDome(radius, latSegs, lonSegs) {
    const r = radius || 1, lat = latSegs || 18, lon = lonSegs || 40;
    const pos = [], nrm = [], idx = [];
    for (let j = 0; j <= lat; j++) {
      const th = (j / lat) * (Math.PI * 0.5);
      const st = Math.sin(th), ct = Math.cos(th);
      for (let i = 0; i <= lon; i++) {
        const ph = (i / lon) * Math.PI * 2;
        const nx = st * Math.cos(ph), ny = ct, nz = st * Math.sin(ph);
        pos.push(nx * r, ny * r, nz * r);
        nrm.push(nx, ny, nz);
      }
    }
    for (let j = 0; j < lat; j++) {
      for (let i = 0; i < lon; i++) {
        const a = j * (lon + 1) + i;
        const b = a + lon + 1;
        idx.push(a, b, a + 1, b, b + 1, a + 1);
      }
    }
    const baseC = pos.length / 3;
    pos.push(0, 0, 0); nrm.push(0, -1, 0);
    for (let i = 0; i <= lon; i++) {
      const ph = (i / lon) * Math.PI * 2;
      pos.push(Math.cos(ph) * r, 0, Math.sin(ph) * r);
      nrm.push(0, -1, 0);
    }
    for (let i = 0; i < lon; i++) {
      idx.push(baseC, baseC + 1 + i, baseC + 2 + i);
    }
    return { pos: new Float32Array(pos), nrm: new Float32Array(nrm), idx: new Uint16Array(idx) };
  }

  function makeTorus(majorR, minorR, majorSegs, minorSegs) {
    const R = majorR || 2.0, r = minorR || 0.42;
    const segM = majorSegs || 56, segm = minorSegs || 22;
    const pos = [], nrm = [], idx = [];
    for (let j = 0; j <= segM; j++) {
      const u = (j / segM) * Math.PI * 2;
      const cu = Math.cos(u), su = Math.sin(u);
      for (let i = 0; i <= segm; i++) {
        const v = (i / segm) * Math.PI * 2;
        const cv = Math.cos(v), sv = Math.sin(v);
        const rr = R + r * cv;
        pos.push(rr * cu, r * sv, rr * su);
        nrm.push(cv * cu, sv, cv * su);
      }
    }
    for (let j = 0; j < segM; j++) {
      for (let i = 0; i < segm; i++) {
        const a = j * (segm + 1) + i;
        const b = a + segm + 1;
        idx.push(a, b, a + 1, b, b + 1, a + 1);
      }
    }
    return { pos: new Float32Array(pos), nrm: new Float32Array(nrm), idx: new Uint16Array(idx) };
  }

  function makeCylinder(radiusTop, radiusBot, height, segs) {
    const rt = radiusTop ?? 1, rb = radiusBot ?? 1, h = height || 2, s = segs || 36;
    const hh = h * 0.5;
    const pos = [], nrm = [], idx = [];
    const slope = (rb - rt) / h;
    for (let j = 0; j <= 1; j++) {
      const y = j === 0 ? hh : -hh;
      const r = j === 0 ? rt : rb;
      for (let i = 0; i <= s; i++) {
        const a = (i / s) * Math.PI * 2;
        const ca = Math.cos(a), sa = Math.sin(a);
        const nl = Math.hypot(ca, slope, sa) || 1;
        pos.push(ca * r, y, sa * r);
        nrm.push(ca / nl, slope / nl, sa / nl);
      }
    }
    for (let i = 0; i < s; i++) {
      const a = i, b = i + s + 1;
      idx.push(a, b, a + 1, b, b + 1, a + 1);
    }
    if (rt > 0.001) {
      const tc = pos.length / 3;
      pos.push(0, hh, 0); nrm.push(0, 1, 0);
      for (let i = 0; i <= s; i++) {
        const a = (i / s) * Math.PI * 2;
        pos.push(Math.cos(a) * rt, hh, Math.sin(a) * rt);
        nrm.push(0, 1, 0);
      }
      for (let i = 0; i < s; i++) idx.push(tc, tc + 2 + i, tc + 1 + i);
    }
    if (rb > 0.001) {
      const bc = pos.length / 3;
      pos.push(0, -hh, 0); nrm.push(0, -1, 0);
      for (let i = 0; i <= s; i++) {
        const a = (i / s) * Math.PI * 2;
        pos.push(Math.cos(a) * rb, -hh, Math.sin(a) * rb);
        nrm.push(0, -1, 0);
      }
      for (let i = 0; i < s; i++) idx.push(bc, bc + 1 + i, bc + 2 + i);
    }
    return { pos: new Float32Array(pos), nrm: new Float32Array(nrm), idx: new Uint16Array(idx) };
  }

  function makeBox(w, h, d) {
    const hw = (w || 1) * 0.5, hh = (h || 1) * 0.5, hd = (d || 1) * 0.5;
    const faces = [
      [[ hw,  hh,  hd], [-hw,  hh,  hd], [-hw, -hh,  hd], [ hw, -hh,  hd], [ 0,  0,  1]],
      [[-hw,  hh, -hd], [ hw,  hh, -hd], [ hw, -hh, -hd], [-hw, -hh, -hd], [ 0,  0, -1]],
      [[ hw,  hh, -hd], [ hw,  hh,  hd], [ hw, -hh,  hd], [ hw, -hh, -hd], [ 1,  0,  0]],
      [[-hw,  hh,  hd], [-hw,  hh, -hd], [-hw, -hh, -hd], [-hw, -hh,  hd], [-1,  0,  0]],
      [[ hw,  hh, -hd], [-hw,  hh, -hd], [-hw,  hh,  hd], [ hw,  hh,  hd], [ 0,  1,  0]],
      [[ hw, -hh,  hd], [-hw, -hh,  hd], [-hw, -hh, -hd], [ hw, -hh, -hd], [ 0, -1,  0]],
    ];
    const pos = [], nrm = [], idx = [];
    for (let f = 0; f < faces.length; f++) {
      const base = f * 4;
      const n = faces[f][4];
      for (let k = 0; k < 4; k++) {
        pos.push(...faces[f][k]);
        nrm.push(...n);
      }
      idx.push(base, base + 1, base + 2, base, base + 2, base + 3);
    }
    return { pos: new Float32Array(pos), nrm: new Float32Array(nrm), idx: new Uint16Array(idx) };
  }

  function makeArch(radius, thickness, depth, segs) {
    const R = radius || 2.0, t = thickness || 0.45, d = (depth || 0.6) * 0.5, s = segs || 28;
    const rIn = Math.max(0.1, R - t * 0.5), rOut = R + t * 0.5;
    const pos = [], nrm = [], idx = [];
    const pushQuad = (a, b, c, e, n) => {
      const base = pos.length / 3;
      pos.push(...a, ...b, ...c, ...e);
      nrm.push(...n, ...n, ...n, ...n);
      idx.push(base, base + 1, base + 2, base, base + 2, base + 3);
    };
    for (let i = 0; i < s; i++) {
      const a0 = (i / s) * Math.PI, a1 = ((i + 1) / s) * Math.PI;
      const c0 = Math.cos(a0), s0 = Math.sin(a0);
      const c1 = Math.cos(a1), s1 = Math.sin(a1);
      const o0f = [c0 * rOut, s0 * rOut,  d], o1f = [c1 * rOut, s1 * rOut,  d];
      const i0f = [c0 * rIn,  s0 * rIn,   d], i1f = [c1 * rIn,  s1 * rIn,   d];
      const o0b = [c0 * rOut, s0 * rOut, -d], o1b = [c1 * rOut, s1 * rOut, -d];
      const i0b = [c0 * rIn,  s0 * rIn,  -d], i1b = [c1 * rIn,  s1 * rIn,  -d];
      pushQuad(o0f, o1f, i1f, i0f, [0, 0, 1]);
      pushQuad(o1b, o0b, i0b, i1b, [0, 0, -1]);
      const no = v3Norm([c0 + c1, s0 + s1, 0]);
      pushQuad(o0b, o1b, o1f, o0f, no);
      pushQuad(i0f, i1f, i1b, i0b, [-no[0], -no[1], 0]);
    }
    pushQuad([rIn, 0, d], [rOut, 0, d], [rOut, 0, -d], [rIn, 0, -d], [0, -1, 0]);
    pushQuad([-rOut, 0, d], [-rIn, 0, d], [-rIn, 0, -d], [-rOut, 0, -d], [0, -1, 0]);
    return { pos: new Float32Array(pos), nrm: new Float32Array(nrm), idx: new Uint16Array(idx) };
  }

  // Folded-wing geometric 3D BOID dart
  function makeBoidDart() {
    const pos = [], nrm = [], idx = [];
    const addTri = (a, b, c) => {
      const n = v3Norm(v3Cross(v3Sub(b, a), v3Sub(c, a)));
      const base = pos.length / 3;
      pos.push(...a, ...b, ...c);
      nrm.push(...n, ...n, ...n);
      idx.push(base, base + 1, base + 2);
    };
    const nose  = [ 0,     0.0,   0.78];
    const spine = [ 0,     0.12, -0.25];
    const keel  = [ 0,    -0.09, -0.20];
    const tail  = [ 0,     0.02, -0.58];
    const lWing = [-0.62,  0.11, -0.44];
    const rWing = [ 0.62,  0.11, -0.44];
    addTri(nose, lWing, spine);
    addTri(nose, spine, rWing);
    addTri(spine, lWing, tail);
    addTri(spine, tail, rWing);
    addTri(nose, keel, lWing);
    addTri(nose, rWing, keel);
    addTri(keel, tail, lWing);
    addTri(keel, rWing, tail);
    return { pos: new Float32Array(pos), nrm: new Float32Array(nrm), idx: new Uint16Array(idx) };
  }

  // ── Procedural Menlo Micro-ASCII Glyph Atlas (4 density tiles: · : + =) ─────
  function buildAsciiAtlasTexture(gl) {
    const cell = 32;
    const glyphs = ["·", ":", "+", "="];
    const c = document.createElement("canvas");
    c.width = cell * glyphs.length;
    c.height = cell;
    const g = c.getContext("2d");
    g.clearRect(0, 0, c.width, c.height);
    g.fillStyle = "#ffffff";
    g.font = `700 ${Math.round(cell * 0.68)}px "Menlo", "SF Mono", ui-monospace, monospace`;
    g.textAlign = "center";
    g.textBaseline = "middle";
    for (let i = 0; i < glyphs.length; i++) {
      g.fillText(glyphs[i], i * cell + cell * 0.5, cell * 0.53);
    }
    const tex = gl.createTexture();
    gl.bindTexture(gl.TEXTURE_2D, tex);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, c);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    return tex;
  }

  // ── GLSL Shaders (Per-Pixel Smooth Lithograph + Printlines + Micro-ASCII) ───
  const VERT_SRC = `
    attribute vec3 aPos;
    attribute vec3 aNrm;
    uniform mat4 uMVP;
    uniform mat4 uModel;
    varying vec3 vWorldNrm;
    varying vec3 vWorldPos;
    void main() {
      vec4 wp = uModel * vec4(aPos, 1.0);
      vWorldPos = wp.xyz;
      vWorldNrm = normalize(mat3(uModel) * aNrm);
      gl_Position = uMVP * vec4(aPos, 1.0);
    }
  `;

  const FRAG_SRC = `
    precision highp float;
    varying vec3 vWorldNrm;
    varying vec3 vWorldPos;
    uniform vec3 uLightDir;
    uniform vec3 uColLit;
    uniform vec3 uColMid;
    uniform vec3 uColDark;
    uniform vec3 uColChar;
    uniform int  uShadeMode;     // 0 = hybrid, 1 = printlines, 2 = ascii
    uniform int  uIsShadow;      // 1 = floor planar cast shadow
    uniform float uScale;        // resolution scale relative to 1080
    uniform float uSheetSeed;
    uniform float uPrintPitch;   // engraved printline pitch
    uniform float uAsciiCell;    // micro-ASCII cell size
    uniform float uShadowAlpha;  // cast shadow opacity cap
    uniform sampler2D uAsciiTex;

    float sampleAscii(vec2 fragPx, float densityIdx) {
      float cell = uAsciiCell * uScale;
      vec2 uv = fract(fragPx / cell);
      float idx = clamp(floor(densityIdx), 0.0, 3.0);
      vec2 atlasUV = vec2((idx + uv.x) * 0.25, 1.0 - uv.y);
      return texture2D(uAsciiTex, atlasUV).a;
    }

    float samplePrintlines(vec2 fragPx, float angleRad, float pitchPx, float thickness) {
      float ca = cos(angleRad), sa = sin(angleRad);
      float proj = fragPx.x * ca + fragPx.y * sa;
      float p = fract(proj / (pitchPx * uScale));
      float d = abs(p - 0.5) * 2.0;
      return 1.0 - smoothstep(thickness - 0.12, thickness + 0.12, d);
    }

    void main() {
      vec2 fp = gl_FragCoord.xy;

      if (uIsShadow == 1) {
        float lineMask = samplePrintlines(fp, 1.570796, uPrintPitch * 0.96, 0.30);
        float ascMask  = sampleAscii(fp, 1.0);
        float pat = (uShadeMode == 2) ? ascMask * 0.34
                  : (uShadeMode == 1) ? lineMask * 0.28
                  : (lineMask * 0.24 + ascMask * 0.12);
        float alpha = clamp(0.06 + pat, 0.0, uShadowAlpha);
        gl_FragColor = vec4(uColChar, alpha);
        return;
      }

      vec3 N = normalize(vWorldNrm);
      vec3 L = normalize(uLightDir);
      float ndotl = dot(N, L);
      float t = clamp(ndotl * 0.5 + 0.5, 0.0, 1.0);

      vec3 baseCol = mix(uColDark, uColMid, smoothstep(0.14, 0.58, t));
      baseCol = mix(baseCol, uColLit, smoothstep(0.54, 0.92, t));

      float midShadow = 1.0 - smoothstep(0.28, 0.66, t);
      float deepShadow = 1.0 - smoothstep(0.10, 0.42, t);

      float diagLines = samplePrintlines(fp, 0.785398, uPrintPitch, 0.30);
      float ascGlyph  = sampleAscii(fp, mix(0.0, 2.8, deepShadow));

      float inkShade = 0.0;
      if (uShadeMode == 0) {
        inkShade = midShadow * diagLines * 0.38 + deepShadow * ascGlyph * 0.44;
      } else if (uShadeMode == 1) {
        inkShade = midShadow * diagLines * 0.44 + deepShadow * samplePrintlines(fp, -0.785398, uPrintPitch, 0.26) * 0.24;
      } else {
        inkShade = midShadow * sampleAscii(fp, mix(0.0, 3.0, midShadow)) * 0.48;
      }

      float grain = fract(sin(dot(floor(fp * 0.5), vec2(12.9898, 78.233)) + uSheetSeed) * 43758.5453);
      vec3 shaded = mix(baseCol, uColDark * 0.68, clamp(inkShade, 0.0, 0.62));
      shaded *= (0.985 + grain * 0.025);

      gl_FragColor = vec4(shaded, 1.0);
    }
  `;

  function compileShader(gl, type, src) {
    const sh = gl.createShader(type);
    gl.shaderSource(sh, src);
    gl.compileShader(sh);
    if (!gl.getShaderParameter(sh, gl.COMPILE_STATUS)) {
      throw new Error("RetroGL3D shader error: " + gl.getShaderInfoLog(sh));
    }
    return sh;
  }

  class RetroGL3D {
    constructor(width, height) {
      this.canvas = document.createElement("canvas");
      this.canvas.width = width || 1080;
      this.canvas.height = height || 1080;
      const gl = this.canvas.getContext("webgl", {
        alpha: true,
        antialias: true,
        premultipliedAlpha: false,
        preserveDrawingBuffer: true,
      });
      if (!gl) throw new Error("RetroGL3D: WebGL unavailable");
      this.gl = gl;

      const vs = compileShader(gl, gl.VERTEX_SHADER, VERT_SRC);
      const fs = compileShader(gl, gl.FRAGMENT_SHADER, FRAG_SRC);
      const prog = gl.createProgram();
      gl.attachShader(prog, vs);
      gl.attachShader(prog, fs);
      gl.linkProgram(prog);
      if (!gl.getProgramParameter(prog, gl.LINK_STATUS)) {
        throw new Error("RetroGL3D link error: " + gl.getProgramInfoLog(prog));
      }
      this.prog = prog;
      this.loc = {
        aPos: gl.getAttribLocation(prog, "aPos"),
        aNrm: gl.getAttribLocation(prog, "aNrm"),
        uMVP: gl.getUniformLocation(prog, "uMVP"),
        uModel: gl.getUniformLocation(prog, "uModel"),
        uLightDir: gl.getUniformLocation(prog, "uLightDir"),
        uColLit: gl.getUniformLocation(prog, "uColLit"),
        uColMid: gl.getUniformLocation(prog, "uColMid"),
        uColDark: gl.getUniformLocation(prog, "uColDark"),
        uColChar: gl.getUniformLocation(prog, "uColChar"),
        uShadeMode: gl.getUniformLocation(prog, "uShadeMode"),
        uIsShadow: gl.getUniformLocation(prog, "uIsShadow"),
        uScale: gl.getUniformLocation(prog, "uScale"),
        uSheetSeed: gl.getUniformLocation(prog, "uSheetSeed"),
        uPrintPitch: gl.getUniformLocation(prog, "uPrintPitch"),
        uAsciiCell: gl.getUniformLocation(prog, "uAsciiCell"),
        uShadowAlpha: gl.getUniformLocation(prog, "uShadowAlpha"),
        uAsciiTex: gl.getUniformLocation(prog, "uAsciiTex"),
      };

      this.asciiTex = buildAsciiAtlasTexture(gl);
      this.meshCache = new Map();
      this.lastVP = m4Identity();
      this.viewportRect = { x: 0, y: 0, w: this.canvas.width, h: this.canvas.height };
    }

    resize(w, h) {
      if (this.canvas.width !== w || this.canvas.height !== h) {
        this.canvas.width = w;
        this.canvas.height = h;
      }
    }

    _getMesh(shape) {
      const key = shape._meshKey || (
        shape.type === "sphere"   ? `sph_${shape.r || 1}` :
        shape.type === "dome"     ? `dom_${shape.r || 1}` :
        shape.type === "torus"    ? `tor_${shape.majorR || 2}_${shape.minorR || 0.42}` :
        shape.type === "cylinder" ? `cyl_${shape.rt ?? shape.r ?? 1}_${shape.rb ?? shape.r ?? 1}_${shape.h || 2}` :
        shape.type === "cone"     ? `con_${shape.r || 1}_${shape.h || 2}` :
        shape.type === "pyramid"  ? `pyr_${shape.r || 1}_${shape.h || 2}` :
        shape.type === "arch"     ? `arc_${shape.r || 2}_${shape.thickness || 0.45}_${shape.depth || 0.6}` :
        shape.type === "boid"     ? "boid_dart" :
        `box_${shape.w || 1}_${shape.h || 1}_${shape.d || 1}`
      );
      if (this.meshCache.has(key)) return this.meshCache.get(key);

      let geo;
      if (shape.geometry) geo = shape.geometry;
      else if (shape.type === "sphere")   geo = makeSphere(shape.r || 1, 28, 44);
      else if (shape.type === "dome")     geo = makeDome(shape.r || 1, 18, 40);
      else if (shape.type === "torus")    geo = makeTorus(shape.majorR || 2.0, shape.minorR || 0.42, 56, 22);
      else if (shape.type === "cylinder") geo = makeCylinder(shape.rt ?? shape.r ?? 1, shape.rb ?? shape.r ?? 1, shape.h || 2, shape.segs || 36);
      else if (shape.type === "cone")     geo = makeCylinder(0.001, shape.r || 1, shape.h || 2, shape.segs || 32);
      else if (shape.type === "pyramid")  geo = makeCylinder(0.001, shape.r || 1, shape.h || 2, 4);
      else if (shape.type === "arch")     geo = makeArch(shape.r || 2.0, shape.thickness || 0.45, shape.depth || 0.6, 30);
      else if (shape.type === "boid")     geo = makeBoidDart();
      else                                geo = makeBox(shape.w || 1, shape.h || 1, shape.d || 1);

      const gl = this.gl;
      const posBuf = gl.createBuffer();
      gl.bindBuffer(gl.ARRAY_BUFFER, posBuf);
      gl.bufferData(gl.ARRAY_BUFFER, geo.pos, gl.STATIC_DRAW);

      const nrmBuf = gl.createBuffer();
      gl.bindBuffer(gl.ARRAY_BUFFER, nrmBuf);
      gl.bufferData(gl.ARRAY_BUFFER, geo.nrm, gl.STATIC_DRAW);

      const idxBuf = gl.createBuffer();
      gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, idxBuf);
      gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, geo.idx, gl.STATIC_DRAW);

      const entry = { posBuf, nrmBuf, idxBuf, count: geo.idx.length };
      this.meshCache.set(key, entry);
      return entry;
    }

    _drawItem(item, vpMat, shadowMat) {
      const gl = this.gl;
      const mesh = this._getMesh(item);
      const model = item.matrix
        ? item.matrix
        : item.vel
          ? m4AlignVel(item.pos || [0, 0, 0], item.vel, item.scale || 1)
          : m4TRS(item.pos, item.rot, item.scale);
      const finalModel = shadowMat ? m4Mul(shadowMat, model) : model;
      const mvp = m4Mul(vpMat, finalModel);

      gl.uniformMatrix4fv(this.loc.uModel, false, finalModel);
      gl.uniformMatrix4fv(this.loc.uMVP, false, mvp);

      gl.bindBuffer(gl.ARRAY_BUFFER, mesh.posBuf);
      gl.enableVertexAttribArray(this.loc.aPos);
      gl.vertexAttribPointer(this.loc.aPos, 3, gl.FLOAT, false, 0, 0);

      gl.bindBuffer(gl.ARRAY_BUFFER, mesh.nrmBuf);
      gl.enableVertexAttribArray(this.loc.aNrm);
      gl.vertexAttribPointer(this.loc.aNrm, 3, gl.FLOAT, false, 0, 0);

      gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, mesh.idxBuf);
      gl.drawElements(gl.TRIANGLES, mesh.count, gl.UNSIGNED_SHORT, 0);
    }

    /**
     * Renders the 3D scene and composites floor cast shadows + 4 physical offset
     * drums directly onto `targetCtx` inside `rect` with `multiply` overprint.
     */
    renderToPress(targetCtx, rect, sceneOpts) {
      const gl = this.gl;
      const w = Math.max(2, Math.round(rect.w));
      const h = Math.max(2, Math.round(rect.h));
      this.resize(w, h);
      this.viewportRect = { x: rect.x, y: rect.y, w, h };

      const defs = (global.RetroPress && global.RetroPress.DEFAULTS) || {};
      const cam = sceneOpts.camera || { eye: [0, 7, 22], target: [0, 1.5, 0], fov: 34 };
      const lightDir = v3Norm(sceneOpts.lightDir || [0.58, 0.82, 0.46]);
      const floorY = sceneOpts.floorY !== undefined ? sceneOpts.floorY : 0;
      const items = sceneOpts.items || [];
      const shadeMode = sceneOpts.shadeMode === "printlines" ? 1 : sceneOpts.shadeMode === "ascii" ? 2 : 0;
      const variant = global.RetroPress.getVariant(sceneOpts.variantIdx || 0);
      const offsets = sceneOpts.offsets || { red: { x: 0, y: 0 }, blue: { x: 0, y: 0 }, grey: { x: 0, y: 0 }, charcoal: { x: 0, y: 0 } };
      const hex01 = global.RetroPress.hexToRgb01;

      const proj = m4Perspective(cam.fov || 34, w / h, 0.2, 220);
      const view = m4LookAt(cam.eye, cam.target, cam.up || [0, 1, 0]);
      const vp = m4Mul(proj, view);
      this.lastVP = vp;

      gl.viewport(0, 0, w, h);
      gl.useProgram(this.prog);
      gl.activeTexture(gl.TEXTURE0);
      gl.bindTexture(gl.TEXTURE_2D, this.asciiTex);
      gl.uniform1i(this.loc.uAsciiTex, 0);
      gl.uniform3fv(this.loc.uLightDir, lightDir);
      gl.uniform3fv(this.loc.uColChar, hex01(variant.charcoal));
      gl.uniform1i(this.loc.uShadeMode, shadeMode);
      gl.uniform1f(this.loc.uScale, Math.min(w, h) / 1080);
      gl.uniform1f(this.loc.uSheetSeed, (sceneOpts.sheetIdx || 0) * 1.37);
      gl.uniform1f(this.loc.uPrintPitch, sceneOpts.printlinePitch || defs.printlinePitch || 6.2);
      gl.uniform1f(this.loc.uAsciiCell, sceneOpts.asciiScale || defs.asciiScale || 10.9);
      gl.uniform1f(this.loc.uShadowAlpha, sceneOpts.shadowAlpha || defs.shadowAlpha || 0.34);

      // Step A: Hardware Depth Pre-Pass (Exact Occlusion Knockout)
      gl.enable(gl.DEPTH_TEST);
      gl.depthMask(true);
      gl.depthFunc(gl.LESS);
      gl.colorMask(false, false, false, false);
      gl.clear(gl.DEPTH_BUFFER_BIT);
      gl.uniform1i(this.loc.uIsShadow, 0);

      for (let i = 0; i < items.length; i++) {
        this._drawItem(items[i], vp, null);
      }

      // Step B: Planar Floor Cast Shadows (y = floorY, Depth-Tested)
      if (sceneOpts.castShadows !== false && items.length) {
        gl.colorMask(true, true, true, true);
        gl.depthMask(false);
        gl.depthFunc(gl.LESS);
        gl.disable(gl.BLEND);
        gl.clearColor(0, 0, 0, 0);
        gl.clear(gl.COLOR_BUFFER_BIT);
        gl.uniform1i(this.loc.uIsShadow, 1);

        const shadowMat = m4ShadowPlane(lightDir, floorY);
        for (let i = 0; i < items.length; i++) {
          if (items[i].castShadow === false) continue;
          this._drawItem(items[i], vp, shadowMat);
        }

        targetCtx.save();
        targetCtx.beginPath();
        targetCtx.rect(rect.x, rect.y, rect.w, rect.h);
        targetCtx.clip();
        targetCtx.globalCompositeOperation = "multiply";
        targetCtx.drawImage(this.canvas, rect.x, rect.y, rect.w, rect.h);
        targetCtx.restore();
        gl.uniform1i(this.loc.uIsShadow, 0);
      }

      // Step C: 4-Drum Separated Lithograph Ink Passes
      const drumColors = {
        grey:     variant.grey,
        blue:     variant.blue,
        red:      variant.red,
        charcoal: [variant.charcoal, variant.charcoal, variant.charcoal],
      };
      const drumOrder = ["grey", "blue", "red", "charcoal"];

      gl.colorMask(true, true, true, true);
      gl.depthMask(false);
      gl.depthFunc(gl.LEQUAL);
      gl.disable(gl.BLEND);

      targetCtx.save();
      targetCtx.beginPath();
      targetCtx.rect(rect.x, rect.y, rect.w, rect.h);
      targetCtx.clip();
      targetCtx.globalCompositeOperation = "multiply";

      for (const drum of drumOrder) {
        const subset = items.filter((it) => (it.drum || "grey") === drum);
        if (!subset.length) continue;

        gl.clearColor(0, 0, 0, 0);
        gl.clear(gl.COLOR_BUFFER_BIT);

        const cols = drumColors[drum];
        gl.uniform3fv(this.loc.uColLit,  hex01(cols[0]));
        gl.uniform3fv(this.loc.uColMid,  hex01(cols[1]));
        gl.uniform3fv(this.loc.uColDark, hex01(cols[2]));

        for (let i = 0; i < subset.length; i++) {
          this._drawItem(subset[i], vp, null);
        }

        const off = offsets[drum] || { x: 0, y: 0 };
        targetCtx.drawImage(this.canvas, rect.x + off.x, rect.y + off.y, rect.w, rect.h);
      }

      targetCtx.restore();
      gl.depthMask(true);
    }

    /**
     * Projects any 3D world point [x, y, z] into 2D canvas coordinates for
     * custom overlays or telemetry callouts locked to moving 3D objects.
     */
    project(p) {
      const m = this.lastVP;
      const x = p[0], y = p[1], z = p[2];
      const cx = m[0] * x + m[4] * y + m[8] * z + m[12];
      const cy = m[1] * x + m[5] * y + m[9] * z + m[13];
      const cz = m[2] * x + m[6] * y + m[10] * z + m[14];
      const cw = m[3] * x + m[7] * y + m[11] * z + m[15];
      if (cw <= 0.001) return { x: -9999, y: -9999, visible: false, depth: cw };
      const nx = cx / cw, ny = cy / cw;
      const r = this.viewportRect;
      return {
        x: r.x + (nx * 0.5 + 0.5) * r.w,
        y: r.y + (0.5 - ny * 0.5) * r.h,
        visible: nx >= -1.15 && nx <= 1.15 && ny >= -1.15 && ny <= 1.15,
        depth: cz / cw,
      };
    }
  }

  function orbitCamera(opts) {
    const o = opts || {};
    const t = o.t || 0;
    const angle = (o.startAngle || 0) + t * (o.speed || 0.35);
    const r = (o.radius || 22) + Math.sin(t * 0.4) * (o.breathe || 0.6);
    const y = (o.height || 6.5) + Math.sin(t * 0.55) * (o.bob || 0.5);
    const target = o.target || [0, 2.2, 0];
    return {
      eye: [target[0] + Math.sin(angle) * r, y, target[2] + Math.cos(angle) * r],
      target,
      fov: o.fov || 34,
    };
  }

  global.RetroGL3D = {
    RetroGL3D,
    orbitCamera,
    m4TRS,
    m4AlignVel,
    makeSphere,
    makeDome,
    makeTorus,
    makeCylinder,
    makeBox,
    makeArch,
    makeBoidDart,
  };
})(window);
