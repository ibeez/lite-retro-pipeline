/**
 * Lite Retro Pipeline — ASCII & IBM Teleprinter Layer (window.RetroASCII)
 * Two clean modes on cotton paper via `multiply`:
 *  1. `drawTeleprinter`: 1974 Bell Labs / IBM Menlo box-drawing & telemetry
 *     readout blocks with optional beat-driven line-by-line reveal.
 *  2. `drawWordShape`: Word-filled ASCII shapes rendered in sun-washed spot inks.
 */
(function (global) {
  "use strict";

  function drawTeleprinter(ctx, spec, timeSec, opts) {
    const o = opts || {};
    const v = global.RetroPress.getVariant(o.variantIdx || 0);
    const drum = spec.drum || "charcoal";
    const off = (o.offsets && o.offsets[drum]) || { x: 0, y: 0 };
    const ink = drum === "blue" ? v.blue[2]
      : drum === "red" ? v.red[2]
      : v.charcoal;

    const x = (spec.x || 48) + off.x;
    const y = (spec.y || 48) + off.y;
    const fontSize = spec.size || 13;
    const lineH = fontSize * 1.42;
    const rawLines = Array.isArray(spec.lines) ? spec.lines : String(spec.text || "").split("\n");

    let visibleCount = rawLines.length;
    if (spec.revealRate) {
      const elapsed = Math.max(0, timeSec - (spec.start || 0));
      visibleCount = Math.min(rawLines.length, Math.floor(elapsed * spec.revealRate) + 1);
    } else if (spec.revealByBeats && Array.isArray(o.beats)) {
      let passed = 1;
      for (let i = 0; i < o.beats.length; i++) {
        const bt = typeof o.beats[i] === "number" ? o.beats[i] : o.beats[i].t;
        if (timeSec >= bt) passed++;
      }
      visibleCount = Math.min(rawLines.length, passed);
    }

    const lines = rawLines.slice(0, visibleCount);
    if (!lines.length) return;

    ctx.save();
    ctx.globalCompositeOperation = "multiply";
    ctx.font = `600 ${fontSize}px "Menlo", "SF Mono", ui-monospace, monospace`;
    ctx.fillStyle = ink;
    ctx.strokeStyle = ink;
    ctx.textAlign = "left";
    ctx.textBaseline = "top";

    const maxCols = Math.max(...rawLines.map((l) => l.length), spec.minCols || 18);
    const charW = ctx.measureText("M").width;
    const boxW = maxCols * charW + 24;
    const boxH = rawLines.length * lineH + (spec.header ? lineH + 14 : 18);

    if (spec.frame !== false) {
      ctx.globalAlpha = 0.28;
      ctx.lineWidth = 1.1;
      ctx.strokeRect(x, y, boxW, boxH);
      if (spec.header) {
        ctx.beginPath();
        ctx.moveTo(x, y + lineH + 8);
        ctx.lineTo(x + boxW, y + lineH + 8);
        ctx.stroke();
      }
    }

    let cy = y + 9;
    if (spec.header) {
      ctx.globalAlpha = 0.82;
      ctx.fillText(spec.header, x + 12, cy);
      cy += lineH + 7;
    }

    ctx.globalAlpha = spec.alpha !== undefined ? spec.alpha : 0.78;
    for (let i = 0; i < lines.length; i++) {
      ctx.fillText(lines[i], x + 12, cy + i * lineH);
    }

    if (spec.cursor && visibleCount < rawLines.length && Math.floor(timeSec * 4) % 2 === 0) {
      const last = lines[lines.length - 1] || "";
      ctx.fillRect(x + 12 + last.length * charW + 3, cy + (lines.length - 1) * lineH + 1, charW * 0.72, fontSize);
    }

    ctx.restore();
  }

  /**
   * Renders a word-filled ASCII shape (from explicit `rows` or a mask function
   * `(col, row, cols, rows) => boolean`) in spot ink via `multiply`.
   */
  function drawWordShape(ctx, spec, opts) {
    const o = opts || {};
    const v = global.RetroPress.getVariant(o.variantIdx || 0);
    const drum = spec.drum || "blue";
    const off = (o.offsets && o.offsets[drum]) || { x: 0, y: 0 };
    const ink = drum === "red" ? v.red[1]
      : drum === "grey" ? v.grey[2]
      : drum === "charcoal" ? v.charcoal
      : v.blue[1];

    const x = (spec.x || 60) + off.x;
    const y = (spec.y || 60) + off.y;
    const fontSize = spec.size || 14;
    const lineH = fontSize * 1.16;

    let rows = [];
    if (Array.isArray(spec.rows)) {
      rows = spec.rows;
    } else if (typeof spec.mask === "function") {
      const cols = spec.cols || 28;
      const nRows = spec.nRows || 14;
      const phrase = (spec.word || "EMERGENCE ").toUpperCase();
      let pIdx = 0;
      for (let r = 0; r < nRows; r++) {
        let line = "";
        for (let c = 0; c < cols; c++) {
          if (spec.mask(c, r, cols, nRows)) {
            line += phrase[pIdx % phrase.length];
            pIdx++;
          } else {
            line += " ";
          }
        }
        rows.push(line);
      }
    }

    if (!rows.length) return;
    ctx.save();
    ctx.globalCompositeOperation = "multiply";
    ctx.font = `700 ${fontSize}px "Menlo", "SF Mono", ui-monospace, monospace`;
    ctx.fillStyle = ink;
    ctx.globalAlpha = spec.alpha !== undefined ? spec.alpha : 0.82;
    ctx.textAlign = "left";
    ctx.textBaseline = "top";
    for (let r = 0; r < rows.length; r++) {
      ctx.fillText(rows[r], x, y + r * lineH);
    }
    ctx.restore();
  }

  global.RetroASCII = {
    drawTeleprinter,
    drawWordShape,
  };
})(window);
