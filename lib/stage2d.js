/**
 * Lite Retro Pipeline — Full 2D Press Stage, Kinetic Typography, Technical
 * Schematic Kit & Coupled 2D BOIDS (window.RetroStage2D)
 *
 * 1974 Bell Labs / IBM / Kandinsky / Paul Rand 4-drum cotton-paper DNA:
 *  - Zero black outlines
 *  - 4-drum separated `multiply` overprints with beat-reactive drum slip
 *  - Procedural diagonal printlines & Menlo micro-ASCII fills
 *  - Multi-plane 2D parallax camera (`{ x, y, zoom, rot }`)
 *  - Technical Schematic Kit: hairline circuit buses with animated signal
 *    pulses, summing junctions, live oscilloscopes, math plots, analog dials
 *  - Coupled 2D folded-wing Reynolds BOIDS avoiding obstacles & scattering on beats
 */
(function (global) {
  "use strict";

  const clamp01 = (v) => Math.max(0, Math.min(1, v));

  // ── Cached Procedural Pattern Fills (Printlines & Micro-ASCII per drum ink) ──
  const patternCache = new Map();

  function getFillStyle(ctx, fillMode, inkHex, darkHex, pitchPx, asciiPx) {
    if (!fillMode || fillMode === "solid") return inkHex;
    const pitch = Math.max(4, Math.round((pitchPx || 6.2) * 10) / 10);
    const cell = Math.max(8, Math.round((asciiPx || 10.9) * 10) / 10);
    const key = `${fillMode}_${inkHex}_${darkHex}_${pitch}_${cell}`;
    if (patternCache.has(key)) return patternCache.get(key);

    const size = fillMode === "ascii" ? Math.round(cell * 4) : Math.round(pitch * 6);
    const tile = document.createElement("canvas");
    tile.width = size;
    tile.height = size;
    const g = tile.getContext("2d");

    g.fillStyle = inkHex;
    g.fillRect(0, 0, size, size);

    if (fillMode === "printlines" || fillMode === "hybrid") {
      g.strokeStyle = darkHex;
      g.globalAlpha = 0.42;
      g.lineWidth = Math.max(1.1, pitch * 0.24);
      for (let k = -size; k < size * 2; k += pitch) {
        g.beginPath();
        g.moveTo(k, 0);
        g.lineTo(k + size, size);
        g.stroke();
      }
    }

    if (fillMode === "ascii" || fillMode === "hybrid") {
      const glyphs = [":", "+", "·", "="];
      g.fillStyle = darkHex;
      g.globalAlpha = fillMode === "ascii" ? 0.56 : 0.34;
      g.font = `700 ${Math.round(cell * 0.72)}px "Menlo", "SF Mono", ui-monospace, monospace`;
      g.textAlign = "center";
      g.textBaseline = "middle";
      const step = fillMode === "ascii" ? cell : cell * 1.35;
      let idx = 0;
      for (let y = step * 0.5; y < size; y += step) {
        for (let x = step * 0.5; x < size; x += step) {
          g.fillText(glyphs[idx % glyphs.length], x, y);
          idx++;
        }
      }
    }

    const pat = ctx.createPattern(tile, "repeat");
    if (patternCache.size > 64) patternCache.clear();
    patternCache.set(key, pat);
    return pat;
  }

  function drumColors(variant, drum) {
    if (drum === "red") return { lit: variant.red[0], mid: variant.red[1], dark: variant.red[2] };
    if (drum === "blue") return { lit: variant.blue[0], mid: variant.blue[1], dark: variant.blue[2] };
    if (drum === "charcoal") return { lit: variant.charcoal, mid: variant.charcoal, dark: variant.charcoal };
    return { lit: variant.grey[0], mid: variant.grey[1], dark: variant.grey[2] };
  }

  // ── 2D Camera Projection (supports per-element parallax) ────────────────────
  function makeProjector(rect, cam) {
    const c = cam || {};
    const cx = rect.x + rect.w * 0.5;
    const cy = rect.y + rect.h * 0.5;
    const unit = Math.min(rect.w, rect.h);
    const camX = c.x || 0;
    const camY = c.y || 0;
    const zoom = c.zoom || 1.0;
    const rot = c.rot || 0;
    const cosR = Math.cos(-rot);
    const sinR = Math.sin(-rot);

    function toScreen(wx, wy, parallax) {
      const p = parallax !== undefined ? parallax : 1.0;
      const dx = (wx - camX * p) * unit * zoom;
      const dy = (wy - camY * p) * unit * zoom;
      return {
        x: cx + dx * cosR - dy * sinR,
        y: cy + dx * sinR + dy * cosR,
        scale: unit * zoom,
        visible: true,
      };
    }

    return { toScreen, unit, zoom, rot, cx, cy };
  }

  function traceRoundedRect(ctx, x, y, w, h, r) {
    const rr = Math.min(r, w * 0.5, h * 0.5);
    ctx.beginPath();
    ctx.moveTo(x + rr, y);
    ctx.arcTo(x + w, y, x + w, y + h, rr);
    ctx.arcTo(x + w, y + h, x, y + h, rr);
    ctx.arcTo(x, y + h, x, y, rr);
    ctx.arcTo(x, y, x + w, y, rr);
    ctx.closePath();
  }

  // ── 1. Big Flat Kandinsky / Paul Rand / Swiss Graphic Primitives ────────────
  function drawShape2D(ctx, s, proj, variant, off, opts) {
    const p = proj.toScreen(s.x || 0, s.y || 0, s.parallax);
    const sc = p.scale;
    const cols = drumColors(variant, s.drum || "grey");
    const baseInk = s.tone === "lit" ? cols.lit : s.tone === "dark" ? cols.dark : cols.mid;
    const fill = getFillStyle(ctx, s.fill, baseInk, cols.dark, opts.printlinePitch, opts.asciiScale);

    ctx.save();
    ctx.translate(p.x + off.x, p.y + off.y);
    ctx.rotate((s.rot || 0) - proj.rot);
    ctx.globalAlpha = s.alpha !== undefined ? s.alpha : 0.94;
    ctx.fillStyle = fill;
    ctx.strokeStyle = baseInk;

    const kind = s.type || "circle";
    if (kind === "circle") {
      const r = (s.r || 0.12) * sc;
      ctx.beginPath();
      ctx.arc(0, 0, r, 0, Math.PI * 2);
      if (s.stroke) { ctx.lineWidth = s.stroke * (sc / 1000); ctx.stroke(); }
      else ctx.fill();
    } else if (kind === "ring") {
      const r = (s.r || 0.14) * sc;
      ctx.lineWidth = (s.thickness || 0.025) * sc;
      ctx.beginPath();
      ctx.arc(0, 0, r, s.a0 || 0, s.a1 !== undefined ? s.a1 : Math.PI * 2);
      ctx.stroke();
    } else if (kind === "semicircle" || kind === "wedge") {
      const r = (s.r || 0.14) * sc;
      const a0 = s.a0 !== undefined ? s.a0 : -Math.PI;
      const a1 = s.a1 !== undefined ? s.a1 : 0;
      ctx.beginPath();
      ctx.moveTo(0, 0);
      ctx.arc(0, 0, r, a0, a1);
      ctx.closePath();
      ctx.fill();
    } else if (kind === "rect" || kind === "pill") {
      const w = (s.w || 0.24) * sc;
      const h = (s.h || 0.12) * sc;
      const rad = kind === "pill" ? Math.min(w, h) * 0.5 : (s.radius || 0) * sc;
      if (rad > 0) {
        traceRoundedRect(ctx, -w * 0.5, -h * 0.5, w, h, rad);
        if (s.stroke) { ctx.lineWidth = s.stroke * (sc / 1000); ctx.stroke(); }
        else ctx.fill();
      } else {
        if (s.stroke) { ctx.lineWidth = s.stroke * (sc / 1000); ctx.strokeRect(-w * 0.5, -h * 0.5, w, h); }
        else ctx.fillRect(-w * 0.5, -h * 0.5, w, h);
      }
    } else if (kind === "polygon") {
      const sides = Math.max(3, s.sides || 3);
      const r = (s.r || 0.12) * sc;
      ctx.beginPath();
      for (let i = 0; i < sides; i++) {
        const a = (i / sides) * Math.PI * 2 - Math.PI * 0.5;
        const px = Math.cos(a) * r, py = Math.sin(a) * r;
        if (i === 0) ctx.moveTo(px, py);
        else ctx.lineTo(px, py);
      }
      ctx.closePath();
      if (s.stroke) { ctx.lineWidth = s.stroke * (sc / 1000); ctx.stroke(); }
      else ctx.fill();
    } else if (kind === "stripes") {
      const w = (s.w || 0.28) * sc;
      const h = (s.h || 0.16) * sc;
      const count = s.count || 7;
      const gap = h / count;
      const barH = gap * (s.duty || 0.45);
      for (let i = 0; i < count; i++) {
        ctx.fillRect(-w * 0.5, -h * 0.5 + i * gap, w, barH);
      }
    } else if (kind === "gridDots") {
      const colsN = s.cols || 6, rowsN = s.rows || 4;
      const sp = (s.spacing || 0.036) * sc;
      const dotR = (s.dotR || 0.006) * sc;
      const ox = -((colsN - 1) * sp) * 0.5;
      const oy = -((rowsN - 1) * sp) * 0.5;
      for (let r = 0; r < rowsN; r++) {
        for (let c = 0; c < colsN; c++) {
          ctx.beginPath();
          ctx.arc(ox + c * sp, oy + r * sp, dotR, 0, Math.PI * 2);
          ctx.fill();
        }
      }
    } else if (kind === "cross") {
      const arm = (s.r || 0.06) * sc;
      const th = (s.thickness || 0.018) * sc;
      ctx.fillRect(-arm, -th * 0.5, arm * 2, th);
      ctx.fillRect(-th * 0.5, -arm, th, arm * 2);
    } else if (kind === "barChart") {
      const vals = s.values || [0.35, 0.62, 0.85, 0.48, 0.94];
      const w = (s.w || 0.28) * sc;
      const h = (s.h || 0.16) * sc;
      const bw = (w / vals.length) * 0.68;
      const step = w / vals.length;
      for (let i = 0; i < vals.length; i++) {
        const bh = Math.max(2, vals[i] * h);
        ctx.fillRect(-w * 0.5 + i * step + (step - bw) * 0.5, h * 0.5 - bh, bw, bh);
      }
    }
    ctx.restore();
  }

  // ── 2. Kinetic 1974 Swiss / IBM Editorial Typography ────────────────────────
  function drawType2D(ctx, spec, timeSec, proj, variant, off) {
    if (spec.start !== undefined && timeSec < spec.start) return;
    if (spec.end !== undefined && timeSec > spec.end) return;

    const p = proj.toScreen(spec.x || 0, spec.y || 0, spec.parallax);
    const sc = p.scale / 1000;
    const cols = drumColors(variant, spec.drum || "charcoal");
    const ink = spec.tone === "dark" ? cols.dark : cols.mid;
    const size = Math.round((spec.size || 54) * sc);
    const rawLines = Array.isArray(spec.lines) ? spec.lines : String(spec.text || "").split("\n");

    const elapsed = Math.max(0, timeSec - (spec.start || 0));
    const revealDur = spec.revealDur || 0.45;
    const prog = clamp01(elapsed / revealDur);

    ctx.save();
    ctx.translate(p.x + off.x, p.y + off.y);
    ctx.rotate((spec.rot || 0) - proj.rot);
    ctx.fillStyle = ink;
    ctx.globalAlpha = spec.alpha !== undefined ? spec.alpha : 0.94;
    ctx.textAlign = spec.align || "left";
    ctx.textBaseline = spec.baseline || "alphabetic";

    const isMono = spec.font === "mono" || spec.type === "ticker";
    const weight = spec.weight || (spec.type === "index" ? 800 : 700);
    ctx.font = isMono
      ? `${weight} ${size}px "Menlo", "SF Mono", ui-monospace, monospace`
      : `${weight} ${size}px "Helvetica Neue", Helvetica, Arial, sans-serif`;

    const lineH = size * (spec.leading || 1.04);
    for (let i = 0; i < rawLines.length; i++) {
      let line = rawLines[i];
      if (spec.reveal === "type") {
        const lineP = clamp01((prog * rawLines.length) - i);
        line = line.slice(0, Math.ceil(line.length * lineP));
      }
      const ly = i * lineH;
      if (spec.reveal === "clip") {
        const lp = clamp01((prog * rawLines.length) - i * 0.45);
        const w = ctx.measureText(rawLines[i]).width + 20;
        const rx = spec.align === "center" ? -w * 0.5 : spec.align === "right" ? -w : -4;
        ctx.save();
        ctx.beginPath();
        ctx.rect(rx, ly - size * 0.92, w, size * 1.24);
        ctx.clip();
        ctx.fillText(line, 0, ly + (1 - lp) * size * 1.12);
        ctx.restore();
      } else {
        ctx.fillText(line, 0, ly);
      }
    }
    ctx.restore();
  }

  // ── 3. Technical Schematic Kit (Circuits, Pulses, Nodes, Oscilloscope, Plot, Dial)
  function samplePolyline(pts, u) {
    if (pts.length < 2) return pts[0] || [0, 0];
    let total = 0;
    const segs = [];
    for (let i = 0; i < pts.length - 1; i++) {
      const len = Math.hypot(pts[i + 1][0] - pts[i][0], pts[i + 1][1] - pts[i][1]);
      segs.push(len);
      total += len;
    }
    let target = clamp01(u) * total;
    for (let i = 0; i < segs.length; i++) {
      if (target <= segs[i] || i === segs.length - 1) {
        const f = segs[i] > 1e-5 ? target / segs[i] : 0;
        return [
          pts[i][0] + (pts[i + 1][0] - pts[i][0]) * f,
          pts[i][1] + (pts[i + 1][1] - pts[i][1]) * f,
        ];
      }
      target -= segs[i];
    }
    return pts[pts.length - 1];
  }

  function drawSchematic(ctx, scSpec, timeSec, proj, variant, offsets, opts) {
    const kind = scSpec.type;
    const drum = scSpec.drum || "charcoal";
    const off = offsets[drum] || { x: 0, y: 0 };
    const cols = drumColors(variant, drum);
    const ink = cols.mid;
    const px = proj.unit / 1000;

    ctx.save();
    ctx.globalCompositeOperation = "multiply";

    if (kind === "circuit") {
      const rawPts = scSpec.points || [[-0.3, 0], [0, 0], [0.3, -0.1]];
      const pts = rawPts.map(([wx, wy]) => {
        const s = proj.toScreen(wx, wy, scSpec.parallax);
        return [s.x + off.x, s.y + off.y];
      });

      ctx.strokeStyle = ink;
      ctx.globalAlpha = scSpec.alpha !== undefined ? scSpec.alpha : 0.62;
      ctx.lineWidth = (scSpec.width || 2.1) * px;
      ctx.lineCap = "round";
      ctx.lineJoin = "round";
      if (scSpec.dash) ctx.setLineDash(scSpec.dash.map((d) => d * px));
      ctx.beginPath();
      for (let i = 0; i < pts.length; i++) {
        if (i === 0) ctx.moveTo(pts[i][0], pts[i][1]);
        else ctx.lineTo(pts[i][0], pts[i][1]);
      }
      ctx.stroke();
      ctx.setLineDash([]);

      if (scSpec.arrow && pts.length >= 2) {
        const a = pts[pts.length - 2], b = pts[pts.length - 1];
        const ang = Math.atan2(b[1] - a[1], b[0] - a[0]);
        const hl = 10 * px;
        ctx.fillStyle = ink;
        ctx.beginPath();
        ctx.moveTo(b[0], b[1]);
        ctx.lineTo(b[0] - Math.cos(ang - 0.45) * hl, b[1] - Math.sin(ang - 0.45) * hl);
        ctx.lineTo(b[0] - Math.cos(ang + 0.45) * hl, b[1] - Math.sin(ang + 0.45) * hl);
        ctx.closePath();
        ctx.fill();
      }

      const pulseCount = scSpec.pulses !== undefined ? scSpec.pulses : 2;
      if (pulseCount > 0) {
        const pDrum = scSpec.pulseDrum || "red";
        const pCol = drumColors(variant, pDrum).mid;
        const speed = scSpec.speed || 0.36;
        const pOff = offsets[pDrum] || { x: 0, y: 0 };
        ctx.fillStyle = pCol;
        ctx.globalAlpha = 0.94;
        for (let k = 0; k < pulseCount; k++) {
          const u = ((timeSec * speed) + k / pulseCount) % 1;
          const pt = samplePolyline(pts, u);
          ctx.beginPath();
          ctx.arc(pt[0] + (pOff.x - off.x), pt[1] + (pOff.y - off.y), (scSpec.pulseR || 5.2) * px, 0, Math.PI * 2);
          ctx.fill();
        }
      }
    } else if (kind === "node") {
      const s = proj.toScreen(scSpec.x || 0, scSpec.y || 0, scSpec.parallax);
      const x = s.x + off.x, y = s.y + off.y;
      const r = (scSpec.r || 0.024) * s.scale;
      ctx.strokeStyle = ink;
      ctx.fillStyle = ink;
      ctx.lineWidth = 2.0 * px;
      ctx.globalAlpha = scSpec.alpha !== undefined ? scSpec.alpha : 0.86;

      if (scSpec.style === "sum") {
        ctx.beginPath(); ctx.arc(x, y, r, 0, Math.PI * 2); ctx.stroke();
        ctx.beginPath();
        ctx.moveTo(x - r * 0.55, y); ctx.lineTo(x + r * 0.55, y);
        ctx.moveTo(x, y - r * 0.55); ctx.lineTo(x, y + r * 0.55);
        ctx.stroke();
      } else if (scSpec.style === "block") {
        const w = (scSpec.w || 0.14) * s.scale;
        const h = (scSpec.h || 0.068) * s.scale;
        traceRoundedRect(ctx, x - w * 0.5, y - h * 0.5, w, h, 8 * px);
        ctx.fillStyle = getFillStyle(ctx, scSpec.fill || "solid", cols.mid, cols.dark, opts.printlinePitch, opts.asciiScale);
        ctx.fill();
        if (scSpec.label) {
          ctx.globalCompositeOperation = "source-over";
          ctx.fillStyle = variant.paper;
          ctx.font = `700 ${Math.round(13 * px)}px "Menlo", monospace`;
          ctx.textAlign = "center"; ctx.textBaseline = "middle";
          ctx.fillText(scSpec.label, x, y);
        }
      } else {
        ctx.beginPath(); ctx.arc(x, y, r, 0, Math.PI * 2); ctx.stroke();
        ctx.beginPath(); ctx.arc(x, y, r * 0.42, 0, Math.PI * 2); ctx.fill();
      }
      if (scSpec.caption) {
        ctx.globalCompositeOperation = "multiply";
        ctx.fillStyle = variant.charcoal;
        ctx.font = `600 ${Math.round(12 * px)}px "Menlo", monospace`;
        ctx.textAlign = "center"; ctx.textBaseline = "top";
        ctx.fillText(scSpec.caption, x, y + r + 8 * px);
      }
    } else if (kind === "oscilloscope" || kind === "wave") {
      const s = proj.toScreen(scSpec.x || 0, scSpec.y || 0, scSpec.parallax);
      const w = (scSpec.w || 0.34) * s.scale;
      const h = (scSpec.h || 0.17) * s.scale;
      const x = s.x - w * 0.5 + off.x;
      const y = s.y - h * 0.5 + off.y;

      ctx.fillStyle = variant.grey[0];
      ctx.globalAlpha = 0.36;
      ctx.fillRect(x, y, w, h);

      ctx.strokeStyle = variant.charcoal;
      ctx.globalAlpha = 0.24;
      ctx.lineWidth = 1.0 * px;
      ctx.strokeRect(x, y, w, h);
      for (let i = 1; i < 8; i++) {
        const gx = x + (w * i) / 8;
        ctx.beginPath(); ctx.moveTo(gx, y); ctx.lineTo(gx, y + h); ctx.stroke();
      }
      for (let j = 1; j < 4; j++) {
        const gy = y + (h * j) / 4;
        ctx.beginPath(); ctx.moveTo(x, gy); ctx.lineTo(x + w, gy); ctx.stroke();
      }

      const wDrum = scSpec.waveDrum || "red";
      const wOff = offsets[wDrum] || { x: 0, y: 0 };
      const wCol = drumColors(variant, wDrum).mid;
      ctx.strokeStyle = wCol;
      ctx.globalAlpha = 0.92;
      ctx.lineWidth = (scSpec.lineWidth || 2.6) * px;
      ctx.beginPath();
      const samples = 96;
      const freq = scSpec.freq || 3.2;
      const speed = scSpec.speed || 2.6;
      for (let i = 0; i <= samples; i++) {
        const u = i / samples;
        const val = typeof scSpec.fn === "function"
          ? scSpec.fn(u, timeSec)
          : Math.sin(u * Math.PI * 2 * freq - timeSec * speed) * 0.55
            + Math.sin(u * Math.PI * 2 * (freq * 2.0) + timeSec * 1.4) * 0.24;
        const vx = x + u * w + (wOff.x - off.x);
        const vy = y + h * 0.5 - val * (h * 0.42) + (wOff.y - off.y);
        if (i === 0) ctx.moveTo(vx, vy);
        else ctx.lineTo(vx, vy);
      }
      ctx.stroke();

      if (scSpec.label) {
        ctx.fillStyle = variant.charcoal;
        ctx.globalAlpha = 0.72;
        ctx.font = `600 ${Math.round(11 * px)}px "Menlo", monospace`;
        ctx.textAlign = "left"; ctx.textBaseline = "bottom";
        ctx.fillText(scSpec.label, x + 2, y - 5 * px);
      }
    } else if (kind === "plot") {
      const s = proj.toScreen(scSpec.x || 0, scSpec.y || 0, scSpec.parallax);
      const w = (scSpec.w || 0.30) * s.scale;
      const h = (scSpec.h || 0.20) * s.scale;
      const x = s.x - w * 0.5 + off.x;
      const y = s.y - h * 0.5 + off.y;
      const fn = typeof scSpec.fn === "function"
        ? scSpec.fn
        : (u) => 0.14 + 0.72 * (1 / (1 + Math.exp(-(u * 8 - 4))));

      const aDrum = scSpec.areaDrum || "blue";
      const aCols = drumColors(variant, aDrum);
      ctx.fillStyle = getFillStyle(ctx, scSpec.fill || "printlines", aCols.lit, aCols.dark, opts.printlinePitch, opts.asciiScale);
      ctx.globalAlpha = 0.56;
      ctx.beginPath();
      ctx.moveTo(x, y + h);
      const N = 64;
      for (let i = 0; i <= N; i++) {
        const u = i / N;
        const v = clamp01(fn(u, timeSec));
        ctx.lineTo(x + u * w, y + h - v * h);
      }
      ctx.lineTo(x + w, y + h);
      ctx.closePath();
      ctx.fill();

      ctx.strokeStyle = aCols.dark;
      ctx.globalAlpha = 0.92;
      ctx.lineWidth = 2.4 * px;
      ctx.beginPath();
      for (let i = 0; i <= N; i++) {
        const u = i / N;
        const v = clamp01(fn(u, timeSec));
        if (i === 0) ctx.moveTo(x + u * w, y + h - v * h);
        else ctx.lineTo(x + u * w, y + h - v * h);
      }
      ctx.stroke();

      ctx.strokeStyle = variant.charcoal;
      ctx.globalAlpha = 0.64;
      ctx.lineWidth = 1.6 * px;
      ctx.beginPath();
      ctx.moveTo(x, y); ctx.lineTo(x, y + h); ctx.lineTo(x + w, y + h);
      ctx.stroke();

      const probeU = scSpec.probeU !== undefined ? scSpec.probeU : ((timeSec * 0.18) % 0.85) + 0.08;
      const probeV = clamp01(fn(probeU, timeSec));
      ctx.fillStyle = variant.red[1];
      ctx.globalAlpha = 0.96;
      ctx.beginPath();
      ctx.arc(x + probeU * w, y + h - probeV * h, 5.5 * px, 0, Math.PI * 2);
      ctx.fill();

      if (scSpec.label) {
        ctx.fillStyle = variant.charcoal;
        ctx.globalAlpha = 0.72;
        ctx.font = `600 ${Math.round(11 * px)}px "Menlo", monospace`;
        ctx.textAlign = "left"; ctx.textBaseline = "bottom";
        ctx.fillText(scSpec.label, x + 2, y - 5 * px);
      }
    } else if (kind === "dial") {
      const s = proj.toScreen(scSpec.x || 0, scSpec.y || 0, scSpec.parallax);
      const x = s.x + off.x, y = s.y + off.y;
      const r = (scSpec.r || 0.068) * s.scale;
      const val = scSpec.value !== undefined ? scSpec.value : 0.5 + 0.36 * Math.sin(timeSec * 1.4);

      ctx.strokeStyle = variant.charcoal;
      ctx.globalAlpha = 0.55;
      ctx.lineWidth = 1.8 * px;
      ctx.beginPath(); ctx.arc(x, y, r, -Math.PI * 1.2, Math.PI * 0.2); ctx.stroke();

      for (let i = 0; i <= 10; i++) {
        const a = -Math.PI * 1.2 + (i / 10) * Math.PI * 1.4;
        ctx.beginPath();
        ctx.moveTo(x + Math.cos(a) * r * 0.82, y + Math.sin(a) * r * 0.82);
        ctx.lineTo(x + Math.cos(a) * r, y + Math.sin(a) * r);
        ctx.stroke();
      }
      const na = -Math.PI * 1.2 + clamp01(val) * Math.PI * 1.4;
      ctx.strokeStyle = variant.red[1];
      ctx.fillStyle = variant.red[1];
      ctx.globalAlpha = 0.94;
      ctx.lineWidth = 2.6 * px;
      ctx.beginPath();
      ctx.moveTo(x, y);
      ctx.lineTo(x + Math.cos(na) * r * 0.86, y + Math.sin(na) * r * 0.86);
      ctx.stroke();
      ctx.beginPath(); ctx.arc(x, y, 4.5 * px, 0, Math.PI * 2); ctx.fill();

      if (scSpec.label) {
        ctx.fillStyle = variant.charcoal;
        ctx.globalAlpha = 0.74;
        ctx.font = `600 ${Math.round(11 * px)}px "Menlo", monospace`;
        ctx.textAlign = "center"; ctx.textBaseline = "top";
        ctx.fillText(scSpec.label, x, y + r * 0.58);
      }
    }

    ctx.restore();
  }

  // ── 4. Coupled 2D Folded-Wing Reynolds BOIDS Flock ──────────────────────────
  class Flock2D {
    constructor(opts) {
      const o = opts || {};
      const defs = (global.RetroPress && global.RetroPress.DEFAULTS) || {};
      this.count = o.count || defs.boids2dCount || 9;
      this.seed = o.seed || 7402;
      this.bounds = o.bounds || { x: 0.44, y: 0.44 };
      this.center = o.center || [0, 0];
      this.maxSpeed = o.maxSpeed || 0.34;
      this.minSpeed = o.minSpeed || 0.16;
      this.drum = o.drum || "charcoal";
      this.accentDrum = o.accentDrum || "red";
      this.accentRatio = o.accentRatio !== undefined ? o.accentRatio : 0.28;
      this.size = o.size || 0.015;
      this.obstacles = o.obstacles || [];
      this.beats = o.beats || [];
      this.dt = 1 / 30;
      this.reset();
    }

    reset() {
      const rng = global.RetroPress.mulberry32(this.seed);
      this.agents = [];
      for (let i = 0; i < this.count; i++) {
        const a = rng() * Math.PI * 2;
        const r = 0.16 + rng() * 0.24;
        const sp = this.minSpeed + rng() * (this.maxSpeed - this.minSpeed);
        this.agents.push({
          x: this.center[0] + Math.cos(a) * r,
          y: this.center[1] + Math.sin(a) * r,
          vx: -Math.sin(a) * sp,
          vy: Math.cos(a) * sp,
          drum: rng() < this.accentRatio ? this.accentDrum : this.drum,
          size: this.size * (0.8 + rng() * 0.4),
        });
      }
      this.simStep = 0;
    }

    _stepOnce(stepIdx) {
      const t = stepIdx * this.dt;
      const dt = this.dt;
      let burst = 0;
      for (let i = 0; i < this.beats.length; i++) {
        const bt = typeof this.beats[i] === "number" ? this.beats[i] : this.beats[i].t;
        if (Math.abs(t - bt) < dt * 0.6) {
          burst = Math.max(burst, typeof this.beats[i] === "number" ? 1.0 : (this.beats[i].strength || 1.0));
        }
      }

      const attrX = this.center[0] + Math.cos(t * 0.65) * 0.22;
      const attrY = this.center[1] + Math.sin(t * 0.95) * 0.16;
      const n = this.agents.length;

      for (let i = 0; i < n; i++) {
        const a = this.agents[i];
        let sx = 0, sy = 0, ax = 0, ay = 0, cx = 0, cy = 0, nb = 0;
        for (let j = 0; j < n; j++) {
          if (i === j) continue;
          const b = this.agents[j];
          const dx = b.x - a.x, dy = b.y - a.y;
          const d2 = dx * dx + dy * dy;
          if (d2 > 1e-6 && d2 < 0.022) {
            nb++;
            ax += b.vx; ay += b.vy;
            cx += b.x; cy += b.y;
            if (d2 < 0.0045) {
              const inv = 1 / Math.sqrt(d2);
              sx -= dx * inv; sy -= dy * inv;
            }
          }
        }
        let fx = sx * 0.18, fy = sy * 0.18;
        if (nb > 0) {
          fx += (ax / nb - a.vx) * 1.4 + (cx / nb - a.x) * 0.9;
          fy += (ay / nb - a.vy) * 1.4 + (cy / nb - a.y) * 0.9;
        }
        fx += (attrX - a.x) * 0.65 - (attrY - a.y) * 0.45;
        fy += (attrY - a.y) * 0.65 + (attrX - a.x) * 0.45;

        for (let k = 0; k < this.obstacles.length; k++) {
          const ob = this.obstacles[k];
          const dx = a.x - ob.x, dy = a.y - ob.y;
          const d = Math.hypot(dx, dy) || 0.001;
          const safe = (ob.r || 0.12) + 0.055;
          if (d < safe) {
            const push = ((safe - d) / safe) * 2.4;
            fx += (dx / d) * push;
            fy += (dy / d) * push;
          }
        }

        if (burst > 0) {
          const rx = a.x - this.center[0], ry = a.y - this.center[1];
          const rl = Math.hypot(rx, ry) || 1;
          fx += (rx / rl) * 3.8 * burst;
          fy += (ry / rl) * 3.8 * burst;
        }

        const maxX = this.center[0] + this.bounds.x;
        const minX = this.center[0] - this.bounds.x;
        const maxY = this.center[1] + this.bounds.y;
        const minY = this.center[1] - this.bounds.y;
        if (a.x > maxX) fx -= (a.x - maxX) * 4.0;
        if (a.x < minX) fx -= (a.x - minX) * 4.0;
        if (a.y > maxY) fy -= (a.y - maxY) * 4.0;
        if (a.y < minY) fy -= (a.y - minY) * 4.0;

        a.vx += fx * dt; a.vy += fy * dt;
        const sp = Math.hypot(a.vx, a.vy) || 0.001;
        const cl = Math.max(this.minSpeed, Math.min(this.maxSpeed * (burst > 0 ? 1.4 : 1), sp));
        a.vx = (a.vx / sp) * cl;
        a.vy = (a.vy / sp) * cl;
        a.x += a.vx * dt;
        a.y += a.vy * dt;
      }
    }

    draw(ctx, timeSec, proj, variant, offsets) {
      const target = Math.max(0, Math.floor((timeSec + 1.5) / this.dt));
      if (target < this.simStep) this.reset();
      while (this.simStep < target) { this._stepOnce(this.simStep); this.simStep++; }

      ctx.save();
      ctx.globalCompositeOperation = "multiply";
      for (const a of this.agents) {
        const s = proj.toScreen(a.x, a.y, 1.0);
        const off = offsets[a.drum] || { x: 0, y: 0 };
        const ang = Math.atan2(a.vy, a.vx) - proj.rot;
        const sz = a.size * s.scale;
        ctx.save();
        ctx.translate(s.x + off.x, s.y + off.y);
        ctx.rotate(ang);
        ctx.fillStyle = drumColors(variant, a.drum).mid;
        ctx.globalAlpha = 0.92;
        ctx.beginPath();
        ctx.moveTo(sz, 0);
        ctx.lineTo(-sz * 0.72, -sz * 0.56);
        ctx.lineTo(-sz * 0.30, 0);
        ctx.lineTo(-sz * 0.72,  sz * 0.56);
        ctx.closePath();
        ctx.fill();
        ctx.restore();
      }
      ctx.restore();
    }
  }

  // ── 5. Main 4-Drum 2D Render Pass ───────────────────────────────────────────
  function renderToPress(ctx, rect, opts) {
    const o = opts || {};
    const variant = global.RetroPress.getVariant(o.variantIdx || 0);
    const offsets = o.offsets || { red: { x: 0, y: 0 }, blue: { x: 0, y: 0 }, grey: { x: 0, y: 0 }, charcoal: { x: 0, y: 0 } };
    const proj = makeProjector(rect, o.camera2d);
    const shapes = o.shapes2d || [];
    const schematics = o.schematics || [];
    const types = o.type2d || [];
    const t = o.t || 0;

    ctx.save();
    ctx.beginPath();
    ctx.rect(rect.x, rect.y, rect.w, rect.h);
    ctx.clip();

    // Pass 1: 4-drum separated big flat Kandinsky/Paul Rand shapes (multiply overprint)
    ctx.globalCompositeOperation = "multiply";
    const drumOrder = ["grey", "blue", "red", "charcoal"];
    for (const drum of drumOrder) {
      const subset = shapes.filter((s) => (s.drum || "grey") === drum);
      if (!subset.length) continue;
      const off = offsets[drum] || { x: 0, y: 0 };
      for (let i = 0; i < subset.length; i++) {
        drawShape2D(ctx, subset[i], proj, variant, off, o);
      }
    }

    // Pass 2: Technical Schematic Kit (circuits, pulses, nodes, oscilloscopes, plots, dials)
    for (let i = 0; i < schematics.length; i++) {
      drawSchematic(ctx, schematics[i], t, proj, variant, offsets, o);
    }

    // Pass 3: Coupled 2D BOIDS flock
    if (o.flock2d) {
      o.flock2d.draw(ctx, t, proj, variant, offsets);
    }

    // Pass 4: Kinetic 1974 Swiss / IBM Editorial Typography (4-drum overprint)
    ctx.globalCompositeOperation = "multiply";
    for (let i = 0; i < types.length; i++) {
      const drum = types[i].drum || "charcoal";
      drawType2D(ctx, types[i], t, proj, variant, offsets[drum] || { x: 0, y: 0 });
    }

    ctx.restore();
    return proj;
  }

  global.RetroStage2D = {
    Flock2D,
    makeProjector,
    getFillStyle,
    renderToPress,
  };
})(window);
