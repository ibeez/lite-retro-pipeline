/**
 * Lite Retro Pipeline — Physical 4-Drum Offset Press (window.RetroPress)
 * Zero-dependency cotton-paper press simulation, sun-washed vintage inks,
 * fixed paper stock presets, beat-reactive drum slip physics, press proof
 * chrome, and PNG plate snapshot export.
 */
(function (global) {
  "use strict";

  const PAL = {
    paper:     "#F5F2EC",
    paperEdge: "#ECE7DD",
    // Drum 1: Coral
    redLit:    "#F58B86",
    redMid:    "#F15C5A",
    redDark:   "#C93E3E",
    // Drum 2: Sky / Cornflower Blue
    blueLit:   "#9DC4E8",
    blueMid:   "#5A9BE0",
    blueDark:  "#396DB0",
    // Drum 3: Misty Seafoam-Stone
    greyLit:   "#DCE5E5",
    greyMid:   "#C1D2D3",
    greyDark:  "#94AAB0",
    // Drum 4: Press Slate Charcoal (never sterile #000)
    charcoal:  "#3C4954",
    charSoft:  "#626E78",
  };

  // Fixed house press defaults (static, never self-mutating)
  const DEFAULTS = {
    variantIdx:     0,
    shadeMode:      "hybrid",
    misreg:         1.7,
    smooth:         true,
    sheetFps:       30,
    paperFps:       10,
    boids3dCount:   12,
    boids2dCount:   9,
    printlinePitch: 6.2,
    asciiScale:     10.9,
    shadowAlpha:    0.34,
    cameraFov:      34,
    cameraSpeed:    0.34,
  };

  const FORMATS = {
    square:   { w: 1080, h: 1080, label: "Square 1:1",    fovBoost: 0 },
    reel:     { w: 1080, h: 1350, label: "Reel 4:5",      fovBoost: 4 },
    vertical: { w: 1080, h: 1920, label: "Vertical 9:16", fovBoost: 9 },
    wide:     { w: 1920, h: 1080, label: "Wide 16:9",     fovBoost: -2 },
    poster:   { w: 1650, h: 2100, label: "Poster 8.5x11", fovBoost: 3 },
    spread:   { w: 2550, h: 1650, label: "Spread 17x11",  fovBoost: -2 },
  };

  // Fixed cotton-paper ink stocks (Stock 0 is the default)
  const STOCKS = [
    { name: "Cotton Press",    paper: "#F5F2EC", paperEdge: "#ECE7DD", red: ["#F58B86", "#F15C5A", "#C93E3E"], blue: ["#9DC4E8", "#5A9BE0", "#396DB0"], grey: ["#DCE5E5", "#C1D2D3", "#94AAB0"], charcoal: "#3C4954" },
    { name: "Warm Sand",       paper: "#F6F2EA", paperEdge: "#EDE6DA", red: ["#F58B86", "#F15C5A", "#C93E3E"], blue: ["#9DC4E8", "#5A9BE0", "#396DB0"], grey: ["#EDE5DA", "#D9CFC3", "#B5A99D"], charcoal: "#3C4954" },
    { name: "1974 Bell Labs",  paper: "#F3ECE0", paperEdge: "#E9DFCE", red: ["#DF7D6A", "#CD6653", "#AD4F3F"], blue: ["#82A8CC", "#618BB5", "#466C91"], grey: ["#E8E2D4", "#D4CCBC", "#B3AA99"], charcoal: "#333942" },
    { name: "Warm Archival",   paper: "#F5ECD9", paperEdge: "#E7DAC0", red: ["#DF7862", "#C95E49", "#A64836"], blue: ["#7DA3C4", "#5983AA", "#406587"], grey: ["#EAE2D1", "#D6CCB9", "#B4A893"], charcoal: "#35373C" },
    { name: "Cool Drafting",   paper: "#EFECE4", paperEdge: "#E2DED2", red: ["#DB8070", "#C86958", "#A75243"], blue: ["#7FA7CE", "#5B89B7", "#426A94"], grey: ["#E4E1D9", "#CFCBC0", "#ACA79B"], charcoal: "#2F3640" },
    { name: "Sun-Faded Proof", paper: "#F4EFE4", paperEdge: "#EAE1D1", red: ["#E38B7A", "#D37463", "#B55D4D"], blue: ["#8DB1D2", "#6E95BC", "#53789C"], grey: ["#EBE5D9", "#D9D2C4", "#BAB1A1"], charcoal: "#3E434B" },
  ];

  function mulberry32(seed) {
    let a = (seed >>> 0) || 1;
    return function () {
      a |= 0;
      a = (a + 0x6D2B79F5) | 0;
      let t = Math.imul(a ^ (a >>> 15), 1 | a);
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }

  function hexToRgb01(hex) {
    const h = hex.replace("#", "");
    const n = parseInt(h, 16);
    return [((n >> 16) & 255) / 255, ((n >> 8) & 255) / 255, (n & 255) / 255];
  }

  function getVariant(idx) {
    const i = ((idx || 0) % STOCKS.length + STOCKS.length) % STOCKS.length;
    return STOCKS[i];
  }

  /**
   * Builds 4 cached cotton-paper press sheets with real fiber tooth, warm deckle
   * vignette, and subtle roller coverage streaks. Cycling between the 4 sheets
   * gives genuine filmed-print life with zero per-frame generation cost.
   */
  class PaperCache {
    constructor(w, h, variantIdx, seed) {
      this.w = w;
      this.h = h;
      this.variantIdx = variantIdx || 0;
      this.seed = seed || 1974;
      this.frames = [];
      this._build();
    }

    _build() {
      const v = getVariant(this.variantIdx);
      this.frames = [];
      for (let f = 0; f < 4; f++) {
        const c = document.createElement("canvas");
        c.width = this.w;
        c.height = this.h;
        const g = c.getContext("2d", { alpha: false });
        const rng = mulberry32(this.seed + f * 7919);

        // Warm cotton base + gentle natural edge warmth
        const rad = g.createRadialGradient(
          this.w * 0.5, this.h * 0.46, Math.min(this.w, this.h) * 0.12,
          this.w * 0.5, this.h * 0.5, Math.max(this.w, this.h) * 0.78
        );
        rad.addColorStop(0, v.paper);
        rad.addColorStop(1, v.paperEdge);
        g.fillStyle = rad;
        g.fillRect(0, 0, this.w, this.h);

        // Faint horizontal offset-roller pressure bands
        g.save();
        for (let i = 0; i < 14; i++) {
          const y = rng() * this.h;
          const bh = 18 + rng() * 56;
          g.fillStyle = i % 2 === 0 ? "rgba(130, 112, 86, 0.014)" : "rgba(255, 252, 245, 0.018)";
          g.fillRect(0, y, this.w, bh);
        }
        g.restore();

        // Micro cotton fibers (short organic hairlines)
        const fiberCount = Math.floor((this.w * this.h) / 1450);
        g.save();
        g.lineWidth = 0.85;
        for (let i = 0; i < fiberCount; i++) {
          const x = rng() * this.w;
          const y = rng() * this.h;
          const len = 3 + rng() * 9;
          const ang = rng() * Math.PI * 2;
          g.strokeStyle = rng() > 0.42
            ? `rgba(116, 100, 78, ${(0.032 + rng() * 0.048).toFixed(3)})`
            : `rgba(255, 252, 246, ${(0.05 + rng() * 0.06).toFixed(3)})`;
          g.beginPath();
          g.moveTo(x, y);
          g.lineTo(x + Math.cos(ang) * len, y + Math.sin(ang) * len);
          g.stroke();
        }
        // Subtle pulp specks
        const speckCount = Math.floor((this.w * this.h) / 3800);
        for (let i = 0; i < speckCount; i++) {
          const x = rng() * this.w;
          const y = rng() * this.h;
          const r = 0.6 + rng() * 1.1;
          g.fillStyle = `rgba(92, 80, 64, ${(0.04 + rng() * 0.06).toFixed(3)})`;
          g.fillRect(x, y, r, r);
        }
        g.restore();

        this.frames.push(c);
      }
    }

    get(sheetIdx) {
      return this.frames[((sheetIdx || 0) % this.frames.length + this.frames.length) % this.frames.length];
    }
  }

  /**
   * Computes deterministic drum slip offsets (base misregistration + beat impulse
   * decay) so scrubbing or exporting frame-by-frame is 100% reproducible.
   */
  function computeDrumOffsets(basePx, timeSec, beats, sheetIdx, seed) {
    const px = Number.isFinite(basePx) ? basePx : DEFAULTS.misreg;
    const rng = mulberry32((seed || 1974) + (sheetIdx || 0) * 131);
    const jitter = () => (rng() - 0.5) * 0.42 * (px / 2.0);

    let kickImpulse = 0;
    if (Array.isArray(beats) && beats.length) {
      for (let i = 0; i < beats.length; i++) {
        const b = beats[i];
        const bt = typeof b === "number" ? b : b.t;
        const bw = typeof b === "number" ? 1.0 : (b.strength || 1.0);
        const dt = timeSec - bt;
        if (dt >= 0 && dt < 0.32) {
          const env = Math.exp(-dt * 12.5) * Math.cos(dt * 28.0);
          kickImpulse += env * bw;
        }
      }
    }
    const slip = Math.max(-2.5, Math.min(3.5, kickImpulse * 2.2));
    const scale = px + slip * (px > 0 ? 1 : 0.45);

    return {
      kickImpulse,
      red:      { x:  0.85 * scale + jitter(), y: -0.55 * scale + jitter() },
      blue:     { x: -0.78 * scale + jitter(), y:  0.62 * scale + jitter() },
      grey:     { x:  0.22 * scale + jitter(), y:  0.28 * scale + jitter() },
      charcoal: { x: -0.18 * scale + jitter(), y: -0.15 * scale + jitter() },
    };
  }

  /**
   * Computes the safe plate rect for either `full` (responsive full-bleed) or
   * `sheet` (centered safe-square plate with breathing cotton-paper margins).
   */
  function getPlateRect(w, h, layout) {
    const pad = Math.round(Math.min(w, h) * 0.044);
    if (layout === "sheet") {
      const side = Math.min(w - pad * 2, h - pad * 3.8);
      const x = Math.round((w - side) * 0.5);
      const y = Math.round((h - side) * 0.48);
      return { x, y, w: side, h: side, pad };
    }
    return { x: pad, y: pad, w: w - pad * 2, h: h - pad * 2, pad };
  }

  /**
   * Subtle ink pinholes & roller texture stamped lightly over finished ink plates
   * so large flat fills feel genuinely inked rather than sterile digital vectors.
   */
  function applyRollerFinish(ctx, w, h, sheetIdx, seed, paperHex) {
    const rng = mulberry32((seed || 1974) + (sheetIdx || 0) * 3571 + 99);
    ctx.save();
    ctx.fillStyle = paperHex || PAL.paper;
    ctx.globalAlpha = 0.24;
    const holes = Math.floor((w * h) / 7200);
    for (let i = 0; i < holes; i++) {
      const x = rng() * w;
      const y = rng() * h;
      const s = 0.8 + rng() * 1.4;
      ctx.fillRect(x, y, s, s);
    }
    ctx.globalCompositeOperation = "multiply";
    ctx.strokeStyle = "rgba(72, 66, 56, 0.026)";
    ctx.lineWidth = 1;
    for (let i = 0; i < 9; i++) {
      const y = rng() * h;
      ctx.beginPath();
      ctx.moveTo(0, y);
      ctx.lineTo(w, y + (rng() - 0.5) * 3);
      ctx.stroke();
    }
    ctx.restore();
  }

  /**
   * Draws press proof sheet chrome: 4 hairline corner crop marks, top-center
   * red/blue registration target, 4-ink spot swatch strip, optional SHEET #
   * counter, optional specLabel, and optional custom footer string.
   */
  function drawPressChrome(ctx, w, h, opts) {
    const o = opts || {};
    const v = getVariant(o.variantIdx || 0);
    const pad = Math.round(Math.min(w, h) * 0.038);
    const markLen = Math.round(Math.min(w, h) * 0.022);
    const markGap = 6;
    const showChrome = o.chrome !== false;
    const footerText = typeof o.footer === "string" ? o.footer.trim() : "";

    ctx.save();
    ctx.globalCompositeOperation = "multiply";

    if (showChrome) {
      // 1. Hairline corner crop marks
      ctx.strokeStyle = v.charcoal;
      ctx.globalAlpha = 0.42;
      ctx.lineWidth = 1.25;
      const corners = [
        [pad, pad, -1, -1],
        [w - pad, pad, 1, -1],
        [pad, h - pad, -1, 1],
        [w - pad, h - pad, 1, 1],
      ];
      for (const [cx, cy, sx, sy] of corners) {
        ctx.beginPath();
        ctx.moveTo(cx + sx * markGap, cy);
        ctx.lineTo(cx + sx * (markGap + markLen), cy);
        ctx.moveTo(cx, cy + sy * markGap);
        ctx.lineTo(cx, cy + sy * (markGap + markLen));
        ctx.stroke();
      }

      // 2. Top-center registration target (red + blue crosshair circle)
      const rx = w * 0.5;
      const ry = pad * 0.62;
      const rr = Math.max(5.5, Math.min(w, h) * 0.0068);
      const slip = o.offsets || { red: { x: 1, y: -0.5 }, blue: { x: -1, y: 0.5 } };

      const drawTarget = (ox, oy, color) => {
        ctx.strokeStyle = color;
        ctx.lineWidth = 1.1;
        ctx.globalAlpha = 0.68;
        ctx.beginPath();
        ctx.arc(rx + ox * 0.5, ry + oy * 0.5, rr, 0, Math.PI * 2);
        ctx.moveTo(rx + ox * 0.5 - rr * 1.65, ry + oy * 0.5);
        ctx.lineTo(rx + ox * 0.5 + rr * 1.65, ry + oy * 0.5);
        ctx.moveTo(rx + ox * 0.5, ry + oy * 0.5 - rr * 1.65);
        ctx.lineTo(rx + ox * 0.5, ry + oy * 0.5 + rr * 1.65);
        ctx.stroke();
      };
      drawTarget(slip.red.x, slip.red.y, v.red[1]);
      drawTarget(slip.blue.x, slip.blue.y, v.blue[1]);

      // 3. Top-left small spec / title code + top-right SHEET # counter
      const fontSz = Math.max(11, Math.round(Math.min(w, h) * 0.0125));
      ctx.font = `600 ${fontSz}px "Menlo", "SF Mono", ui-monospace, monospace`;
      ctx.fillStyle = v.charcoal;
      ctx.globalAlpha = 0.58;
      ctx.textBaseline = "middle";
      if (o.specLabel) {
        ctx.textAlign = "left";
        ctx.fillText(o.specLabel, pad + 4, ry);
      }
      if (o.sheetCounter !== false) {
        const num = String(Math.max(1, (o.sheetIdx || 0) + 1)).padStart(3, "0");
        ctx.textAlign = "right";
        ctx.fillText(`SHEET #${num}`, w - pad - 4, ry);
      }

      // 4. Bottom-left 4-ink spot swatch strip
      const swY = h - pad * 0.62;
      const swSize = Math.max(9, Math.round(Math.min(w, h) * 0.0105));
      const swatches = [v.red[1], v.blue[1], v.grey[1], v.charcoal];
      ctx.globalAlpha = 0.85;
      for (let i = 0; i < swatches.length; i++) {
        ctx.fillStyle = swatches[i];
        ctx.fillRect(pad + 4 + i * (swSize + 5), swY - swSize * 0.5, swSize, swSize);
      }
    }

    // 5. Optional user-supplied footer text (off by default)
    if (footerText) {
      const fSize = Math.max(12, Math.round(Math.min(w, h) * 0.0135));
      const fy = h - pad * 0.62;
      ctx.font = `600 ${fSize}px "Menlo", "SF Mono", ui-monospace, monospace`;
      ctx.fillStyle = v.charcoal;
      ctx.globalAlpha = 0.72;
      ctx.textAlign = "right";
      ctx.textBaseline = "middle";
      ctx.fillText(footerText, w - pad - 4, fy);
    }

    ctx.restore();
  }

  /**
   * Downloads the current press sheet canvas as a PNG.
   */
  function snapshotPlate(canvas, filename) {
    const name = filename || `retro-plate-${Date.now()}.png`;
    const a = document.createElement("a");
    a.download = name;
    a.href = canvas.toDataURL("image/png");
    a.click();
  }

  global.RetroPress = {
    PAL,
    DEFAULTS,
    FORMATS,
    STOCKS,
    PROOF_VARIANTS: STOCKS,
    PaperCache,
    mulberry32,
    hexToRgb01,
    getVariant,
    computeDrumOffsets,
    getPlateRect,
    applyRollerFinish,
    drawPressChrome,
    snapshotPlate,
  };
})(window);
