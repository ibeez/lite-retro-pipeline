/**
 * Lite Retro Pipeline — Offset-Printed Footage Layer (window.RetroFootage)
 * Loads a pre-stitched MP4 (auto-preloaded into an in-RAM Blob URL over HTTP
 * for instant deterministic frame seeking during headless Chrome export) and
 * prints it through either a warm 2-ink cotton-paper halftone filter OR a
 * 4-drum Menlo ASCII rotoscope.
 */
(function (global) {
  "use strict";

  class FootagePlate {
    constructor(src, opts) {
      this.src = src;
      this.opts = opts || {};
      this.video = document.createElement("video");
      this.video.muted = true;
      this.video.playsInline = true;
      this.video.preload = "auto";
      this.video.crossOrigin = "anonymous";
      this.ready = false;
      this._buf = document.createElement("canvas");
      this._bctx = this._buf.getContext("2d", { willReadFrequently: true });
      this._loadPromise = this._init();
    }

    async _init() {
      let url = this.src;
      if (window.location.protocol.startsWith("http")) {
        try {
          const resp = await fetch(this.src);
          if (resp.ok) {
            const blob = await resp.blob();
            url = URL.createObjectURL(blob);
          }
        } catch (_) {}
      }
      this.video.src = url;
      await new Promise((resolve) => {
        const done = () => { this.ready = true; resolve(); };
        this.video.addEventListener("loadeddata", done, { once: true });
        this.video.addEventListener("error", () => resolve(), { once: true });
        this.video.load();
      });
    }

    async seekTo(timeSec) {
      await this._loadPromise;
      if (!this.ready || !Number.isFinite(this.video.duration) || this.video.duration <= 0) return;
      const target = Math.max(0, Math.min(this.video.duration - 0.02, timeSec % this.video.duration));
      if (Math.abs(this.video.currentTime - target) < 0.012) return;
      await new Promise((resolve) => {
        let settled = false;
        const finish = () => { if (!settled) { settled = true; resolve(); } };
        this.video.addEventListener("seeked", finish, { once: true });
        this.video.currentTime = target;
        setTimeout(finish, 350);
      });
    }

    /**
     * Draws the current video frame through a sun-washed 2-ink press halftone
     * filter onto cotton paper inside `box = { x, y, w, h, radius, drum }`.
     */
    draw(ctx, box, opts) {
      if (!this.ready || this.video.readyState < 2) return;
      const o = opts || {};
      const v = global.RetroPress.getVariant(o.variantIdx || 0);
      const drum = box.drum || "blue";
      const off = (o.offsets && o.offsets[drum]) || { x: 0, y: 0 };

      const scale = Math.min(1, 540 / Math.max(1, box.w));
      const bw = Math.max(2, Math.round(box.w * scale));
      const bh = Math.max(2, Math.round(box.h * scale));
      if (this._buf.width !== bw || this._buf.height !== bh) {
        this._buf.width = bw;
        this._buf.height = bh;
      }

      const vw = this.video.videoWidth || 16;
      const vh = this.video.videoHeight || 9;
      const vr = vw / vh;
      const br = bw / bh;
      let sx = 0, sy = 0, sw = vw, sh = vh;
      if (vr > br) { sw = vh * br; sx = (vw - sw) * 0.5; }
      else { sh = vw / br; sy = (vh - sh) * 0.5; }
      this._bctx.drawImage(this.video, sx, sy, sw, sh, 0, 0, bw, bh);

      const img = this._bctx.getImageData(0, 0, bw, bh);
      const d = img.data;
      const hex = global.RetroPress.hexToRgb01;
      const hi = hex(v.paper);
      const mid = hex(drum === "red" ? v.red[1] : drum === "charcoal" ? v.charcoal : v.blue[1]);
      const lo = hex(drum === "red" ? v.red[2] : drum === "charcoal" ? v.charcoal : v.blue[2]);

      for (let y = 0; y < bh; y++) {
        const lineBoost = (y % 4 === 0) ? -0.045 : 0.015;
        for (let x = 0; x < bw; x++) {
          const i = (y * bw + x) * 4;
          let lum = (0.299 * d[i] + 0.587 * d[i + 1] + 0.114 * d[i + 2]) / 255;
          lum = Math.max(0, Math.min(1, (lum - 0.12) * 1.24 + lineBoost));
          let r, g, b;
          if (lum > 0.55) {
            const t = (lum - 0.55) / 0.45;
            r = mid[0] + (hi[0] - mid[0]) * t;
            g = mid[1] + (hi[1] - mid[1]) * t;
            b = mid[2] + (hi[2] - mid[2]) * t;
          } else {
            const t = lum / 0.55;
            r = lo[0] + (mid[0] - lo[0]) * t;
            g = lo[1] + (mid[1] - lo[1]) * t;
            b = lo[2] + (mid[2] - lo[2]) * t;
          }
          d[i] = r * 255;
          d[i + 1] = g * 255;
          d[i + 2] = b * 255;
          d[i + 3] = 255;
        }
      }
      this._bctx.putImageData(img, 0, 0);

      ctx.save();
      ctx.globalCompositeOperation = "multiply";
      ctx.globalAlpha = box.alpha !== undefined ? box.alpha : 0.92;
      const rx = box.x + off.x, ry = box.y + off.y;
      if (box.radius) {
        const r = box.radius;
        ctx.beginPath();
        ctx.moveTo(rx + r, ry);
        ctx.arcTo(rx + box.w, ry, rx + box.w, ry + box.h, r);
        ctx.arcTo(rx + box.w, ry + box.h, rx, ry + box.h, r);
        ctx.arcTo(rx, ry + box.h, rx, ry, r);
        ctx.arcTo(rx, ry, rx + box.w, ry, r);
        ctx.closePath();
        ctx.clip();
      }
      ctx.drawImage(this._buf, rx, ry, box.w, box.h);
      ctx.restore();
    }

    /**
     * 1974 Bell Labs / Ken Knowlton 4-drum offset-printed ASCII rotoscope.
     * Samples the current video frame onto a Menlo monospace lattice and
     * separates the subject across ink drums with physical drum misregistration.
     */
    drawAsciiRotoscope(ctx, box, opts) {
      if (!this.ready || this.video.readyState < 2) return;
      const o = opts || {};
      const v = global.RetroPress.getVariant(o.variantIdx || 0);
      const shadeMode = box.shadeMode || o.shadeMode || "hybrid";
      const timeSec = o.timeSec || 0;
      const duration = o.duration || 3.0;
      const loopPhase = (timeSec / Math.max(0.001, duration)) * Math.PI * 2;

      const cols = box.cols || 76;
      const charAspect = 0.60;
      const cellW = box.w / cols;
      const cellH = cellW / charAspect;
      const rows = box.rows || Math.max(8, Math.round(box.h / cellH));
      const actualCellH = box.h / rows;

      if (this._buf.width !== cols || this._buf.height !== rows) {
        this._buf.width = cols;
        this._buf.height = rows;
      }

      const vw = this.video.videoWidth || 16;
      const vh = this.video.videoHeight || 9;
      const vr = vw / vh;
      const br = box.w / box.h;
      let sx = 0, sy = 0, sw = vw, sh = vh;
      if (vr > br) { sw = vh * br; sx = (vw - sw) * 0.5; }
      else { sh = vw / br; sy = (vh - sh) * 0.5; }
      this._bctx.drawImage(this.video, sx, sy, sw, sh, 0, 0, cols, rows);

      const d = this._bctx.getImageData(0, 0, cols, rows).data;
      const bgThresh = box.bgThreshold !== undefined ? box.bgThreshold : 0.11;
      const ramp = box.ramp || (shadeMode === "printlines" ? " .:-~=≡#" : " .,:;-~=+*#%@");
      const finRamp = box.finRamp || " .,:;~-/\\+=";
      const word = (box.word || "").toUpperCase();
      const useWord = shadeMode === "ascii" && word.length > 0;
      const subjectDrum = box.subjectDrum || "red";
      const finDrum = box.finDrum || "blue";
      const eyeDrum = box.eyeDrum || "charcoal";
      const paletteMode = box.paletteMode || "warm";
      const scatter = Math.max(0, Math.min(1, box.scatter || 0));

      const passes = {
        water:    { drum: finDrum,     ink: v.blue[0],  alpha: box.waterAlpha !== undefined ? box.waterAlpha : 0.40, weight: "500", cells: [] },
        finLit:   { drum: finDrum,     ink: v.blue[0],  alpha: 0.68, weight: "600", cells: [] },
        finMid:   { drum: finDrum,     ink: v.blue[1],  alpha: 0.84, weight: "700", cells: [] },
        subLit:   { drum: subjectDrum, ink: subjectDrum === "blue" ? v.blue[0] : v.red[0], alpha: 0.80, weight: "600", cells: [] },
        subMid:   { drum: subjectDrum, ink: subjectDrum === "blue" ? v.blue[1] : v.red[1], alpha: 0.92, weight: "700", cells: [] },
        subDark:  { drum: subjectDrum, ink: subjectDrum === "blue" ? v.blue[2] : v.red[2], alpha: 0.96, weight: "700", cells: [] },
        accent:   { drum: "red",       ink: v.red[1],   alpha: 0.94, weight: "700", cells: [] },
        eye:      { drum: eyeDrum,     ink: v.charcoal, alpha: 0.94, weight: "700", cells: [] },
      };

      const scatterGlyphs = "·-~=:;";
      let wordIdx = 0;
      for (let r = 0; r < rows; r++) {
        const py = box.y + r * actualCellH;
        const rowHash = Math.sin(r * 73.13 + timeSec * 19.7) * 43758.5453;
        const rowRand = rowHash - Math.floor(rowHash);
        const rowShiftX = scatter > 0.01 ? (rowRand - 0.5) * 2.0 * scatter * cellW * 16.0 : 0;
        for (let c = 0; c < cols; c++) {
          const i = (r * cols + c) * 4;
          const R = d[i], G = d[i + 1], B = d[i + 2];
          const lum = (0.299 * R + 0.587 * G + 0.114 * B) / 255;
          const mx = Math.max(R, G, B);
          const mn = Math.min(R, G, B);
          const sat = (mx - mn) / (mx + 1);
          const warm = Math.max(0, (R - B) / 255);
          const darkness = 1 - lum;
          const strength = Math.max(darkness, sat * 0.95, warm * 1.15);
          const px = box.x + c * cellW;

          if (strength < bgThresh) {
            if (box.waterRipples !== false) {
              const wave = Math.sin(c * 0.24 - loopPhase + Math.sin(r * 0.35) * 1.4)
                         + Math.cos(r * 0.52 + c * 0.08 + loopPhase);
              const hash = Math.sin(c * 127.1 + r * 311.7) * 43758.5453;
              const frac = hash - Math.floor(hash);
              const waveCut = box.waterWaveCut !== undefined ? box.waterWaveCut : 1.56;
              if (wave > waveCut && frac > 0.62) {
                const ch = wave > waveCut + 0.26 ? "~" : (frac > 0.84 ? "·" : "-");
                passes.water.cells.push([ch, px, py]);
              } else if (box.bubbles !== false && c > cols * 0.70 && c < cols * 0.94) {
                const driftR = (r + (timeSec / Math.max(0.001, duration)) * rows * 0.5) % rows;
                const bh = Math.sin(c * 91.7 + Math.floor(driftR) * 269.3) * 19381.1;
                if (bh - Math.floor(bh) > 0.992) {
                  passes.water.cells.push(["°", px, py]);
                }
              }
            }
            continue;
          }

          const cellHash = Math.sin(c * 91.3 + r * 241.7 + Math.floor(timeSec * 12) * 13.7) * 43758.5453;
          const cellFrac = cellHash - Math.floor(cellHash);
          if (scatter > 0.01 && cellFrac < scatter * 0.62) {
            if (cellFrac < scatter * 0.34) {
              const scCh = scatterGlyphs[Math.floor((cellFrac * 97) % scatterGlyphs.length)];
              const target = cellFrac < scatter * 0.17 ? passes.finLit : passes.subLit;
              target.cells.push([scCh, px + rowShiftX, py]);
            }
            continue;
          }
          const drawX = px + rowShiftX * 0.45;

          if (paletteMode === "abyss") {
            const isHeroAccent = warm > 0.24 && R > 150 && (R - G) > 25;
            const rawTone = Math.max(0, Math.min(1, (0.90 - lum) / 0.72));
            const tone = 0.20 + 0.80 * rawTone;
            let ch;
            if (useWord) {
              ch = word[wordIdx % word.length];
              wordIdx++;
              if (ch === " ") ch = "·";
            } else {
              const ri = Math.min(ramp.length - 1, Math.max(2, Math.round(tone * (ramp.length - 1))));
              ch = ramp[ri];
            }
            if (isHeroAccent) passes.accent.cells.push([ch, drawX, py]);
            else if (rawTone > 0.86) passes.eye.cells.push([ch, drawX, py]);
            else if (rawTone > 0.50) passes.subDark.cells.push([ch, drawX, py]);
            else if (rawTone > 0.24) passes.subMid.cells.push([ch, drawX, py]);
            else passes.subLit.cells.push([ch, drawX, py]);
            continue;
          }

          const rawTone = Math.max(0, Math.min(1, (0.88 - lum) / 0.62));
          const tone = 0.24 + 0.76 * rawTone;
          const isEye = lum < 0.36 && sat < 0.56;
          const isVeilFin = !isEye && (warm < 0.22 || sat < 0.34);

          if (isEye) {
            const ch = lum < 0.24 ? "@" : "#";
            passes.eye.cells.push([ch, drawX, py]);
          } else if (!isVeilFin) {
            let ch;
            if (useWord) {
              ch = word[wordIdx % word.length];
              wordIdx++;
              if (ch === " ") ch = "·";
            } else {
              const ri = Math.min(ramp.length - 1, Math.max(2, Math.round(tone * (ramp.length - 1))));
              ch = ramp[ri];
            }
            if (rawTone > 0.60) passes.subDark.cells.push([ch, drawX, py]);
            else if (rawTone > 0.26) passes.subMid.cells.push([ch, drawX, py]);
            else passes.subLit.cells.push([ch, drawX, py]);
          } else {
            const finTone = Math.max(0, Math.min(1, (strength - bgThresh) / 0.50));
            const fi = Math.min(finRamp.length - 1, Math.max(2, Math.round(finTone * (finRamp.length - 1))));
            const ch = shadeMode === "printlines" ? (finTone > 0.42 ? "=" : "-") : finRamp[fi];
            if (finTone > 0.38) passes.finMid.cells.push([ch, drawX, py]);
            else passes.finLit.cells.push([ch, drawX, py]);
          }
        }
      }

      const fontSize = Math.max(7, Math.round(actualCellH * 0.96));
      ctx.save();
      ctx.globalCompositeOperation = "multiply";
      ctx.textAlign = "left";
      ctx.textBaseline = "top";
      if (box.radius) {
        const r = box.radius;
        ctx.beginPath();
        ctx.moveTo(box.x + r, box.y);
        ctx.arcTo(box.x + box.w, box.y, box.x + box.w, box.y + box.h, r);
        ctx.arcTo(box.x + box.w, box.y + box.h, box.x, box.y + box.h, r);
        ctx.arcTo(box.x, box.y + box.h, box.x, box.y, r);
        ctx.arcTo(box.x, box.y, box.x + box.w, box.y, r);
        ctx.closePath();
        ctx.clip();
      }

      const masterAlpha = box.alpha !== undefined ? box.alpha : 1.0;
      const order = ["water", "finLit", "finMid", "subLit", "subMid", "subDark", "accent", "eye"];
      for (const key of order) {
        const p = passes[key];
        if (!p.cells.length) continue;
        const off = (o.offsets && o.offsets[p.drum]) || { x: 0, y: 0 };
        ctx.fillStyle = p.ink;
        ctx.globalAlpha = p.alpha * masterAlpha;
        ctx.font = `${p.weight} ${fontSize}px "Menlo", "SF Mono", ui-monospace, monospace`;
        for (let k = 0; k < p.cells.length; k++) {
          const cell = p.cells[k];
          ctx.fillText(cell[0], cell[1] + off.x, cell[2] + off.y);
        }
      }
      ctx.restore();
    }
  }

  global.RetroFootage = { FootagePlate };
})(window);
