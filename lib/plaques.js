/**
 * Lite Retro Pipeline — Semiotic Plaques, Flat 2D Datums & Image Plate Glazer
 * (window.RetroPlaques)
 *
 * Soft rounded-corner (10px radius) industrial semiotic badges with
 * cotton-paper knockout icons inspired by Ron Cobb's signage and 1974 NASA/IBM
 * manuals, plus flat Kandinsky/Paul Rand 2D datum marks and transparent PNG
 * diagram glazing onto cotton paper via `multiply`.
 */
(function (global) {
  "use strict";

  function roundedRectPath(ctx, x, y, w, h, r) {
    const rr = Math.min(r, w * 0.5, h * 0.5);
    ctx.beginPath();
    ctx.moveTo(x + rr, y);
    ctx.arcTo(x + w, y, x + w, y + h, rr);
    ctx.arcTo(x + w, y + h, x, y + h, rr);
    ctx.arcTo(x, y + h, x, y, rr);
    ctx.arcTo(x, y, x + w, y, rr);
    ctx.closePath();
  }

  // 12 paper-knockout geometric semiotic icons (drawn centered at 0,0 in [-r, r])
  const ICONS = {
    orbit(ctx, r) {
      ctx.lineWidth = r * 0.16;
      ctx.beginPath(); ctx.ellipse(0, 0, r * 0.88, r * 0.44, -0.45, 0, Math.PI * 2); ctx.stroke();
      ctx.beginPath(); ctx.arc(0, 0, r * 0.24, 0, Math.PI * 2); ctx.fill();
      ctx.beginPath(); ctx.arc(r * 0.64, -r * 0.36, r * 0.13, 0, Math.PI * 2); ctx.fill();
    },
    flock(ctx, r) {
      const drawDart = (x, y, s) => {
        ctx.beginPath();
        ctx.moveTo(x + s, y);
        ctx.lineTo(x - s * 0.7, y - s * 0.56);
        ctx.lineTo(x - s * 0.3, y);
        ctx.lineTo(x - s * 0.7, y + s * 0.56);
        ctx.closePath();
        ctx.fill();
      };
      drawDart(r * 0.34, -r * 0.24, r * 0.44);
      drawDart(-r * 0.28, -r * 0.38, r * 0.30);
      drawDart(-r * 0.18, r * 0.34, r * 0.34);
    },
    lattice(ctx, r) {
      ctx.lineWidth = r * 0.14;
      const pts = [[-0.55, -0.55], [0.55, -0.55], [0.55, 0.55], [-0.55, 0.55], [0, 0]];
      ctx.beginPath();
      ctx.moveTo(pts[0][0] * r, pts[0][1] * r);
      ctx.lineTo(pts[1][0] * r, pts[1][1] * r);
      ctx.lineTo(pts[2][0] * r, pts[2][1] * r);
      ctx.lineTo(pts[3][0] * r, pts[3][1] * r);
      ctx.closePath();
      ctx.moveTo(pts[0][0] * r, pts[0][1] * r); ctx.lineTo(pts[2][0] * r, pts[2][1] * r);
      ctx.moveTo(pts[1][0] * r, pts[1][1] * r); ctx.lineTo(pts[3][0] * r, pts[3][1] * r);
      ctx.stroke();
      for (const [px, py] of pts) {
        ctx.beginPath(); ctx.arc(px * r, py * r, r * 0.15, 0, Math.PI * 2); ctx.fill();
      }
    },
    signal(ctx, r) {
      ctx.lineWidth = r * 0.16;
      for (let i = 1; i <= 3; i++) {
        ctx.beginPath();
        ctx.arc(0, r * 0.45, r * 0.28 * i, -Math.PI * 0.82, -Math.PI * 0.18);
        ctx.stroke();
      }
      ctx.beginPath(); ctx.arc(0, r * 0.45, r * 0.14, 0, Math.PI * 2); ctx.fill();
    },
    compute(ctx, r) {
      ctx.lineWidth = r * 0.15;
      ctx.strokeRect(-r * 0.5, -r * 0.5, r, r);
      ctx.fillRect(-r * 0.24, -r * 0.24, r * 0.48, r * 0.48);
      for (const d of [-0.28, 0.28]) {
        ctx.beginPath();
        ctx.moveTo(d * r, -r * 0.5); ctx.lineTo(d * r, -r * 0.82);
        ctx.moveTo(d * r,  r * 0.5); ctx.lineTo(d * r,  r * 0.82);
        ctx.moveTo(-r * 0.5, d * r); ctx.lineTo(-r * 0.82, d * r);
        ctx.moveTo( r * 0.5, d * r); ctx.lineTo( r * 0.82, d * r);
        ctx.stroke();
      }
    },
    atom(ctx, r) {
      ctx.lineWidth = r * 0.13;
      for (let k = 0; k < 3; k++) {
        ctx.beginPath();
        ctx.ellipse(0, 0, r * 0.84, r * 0.34, (k * Math.PI) / 3, 0, Math.PI * 2);
        ctx.stroke();
      }
      ctx.beginPath(); ctx.arc(0, 0, r * 0.18, 0, Math.PI * 2); ctx.fill();
    },
    delta(ctx, r) {
      ctx.lineWidth = r * 0.17;
      ctx.beginPath();
      ctx.moveTo(0, -r * 0.72);
      ctx.lineTo(r * 0.74, r * 0.62);
      ctx.lineTo(-r * 0.74, r * 0.62);
      ctx.closePath();
      ctx.stroke();
    },
    eye(ctx, r) {
      ctx.lineWidth = r * 0.15;
      ctx.beginPath();
      ctx.moveTo(-r * 0.82, 0);
      ctx.quadraticCurveTo(0, -r * 0.72, r * 0.82, 0);
      ctx.quadraticCurveTo(0,  r * 0.72, -r * 0.82, 0);
      ctx.closePath();
      ctx.stroke();
      ctx.beginPath(); ctx.arc(0, 0, r * 0.24, 0, Math.PI * 2); ctx.fill();
    },
    grid(ctx, r) {
      const s = r * 0.48;
      ctx.fillRect(-s * 1.15, -s * 1.15, s * 0.9, s * 0.9);
      ctx.fillRect( s * 0.25, -s * 1.15, s * 0.9, s * 0.9);
      ctx.fillRect(-s * 1.15,  s * 0.25, s * 0.9, s * 0.9);
      ctx.lineWidth = r * 0.14;
      ctx.strokeRect(s * 0.25, s * 0.25, s * 0.9, s * 0.9);
    },
    node(ctx, r) {
      ctx.lineWidth = r * 0.16;
      ctx.beginPath(); ctx.arc(0, 0, r * 0.68, 0, Math.PI * 2); ctx.stroke();
      ctx.beginPath(); ctx.moveTo(-r * 0.68, 0); ctx.lineTo(r * 0.68, 0); ctx.stroke();
      ctx.beginPath(); ctx.moveTo(0, -r * 0.68); ctx.lineTo(0, r * 0.68); ctx.stroke();
    },
    sovereign(ctx, r) {
      ctx.lineWidth = r * 0.15;
      ctx.beginPath();
      ctx.moveTo(-r * 0.64, r * 0.56);
      ctx.lineTo(-r * 0.64, -r * 0.35);
      ctx.lineTo(-r * 0.22, 0.02 * r);
      ctx.lineTo(0, -r * 0.62);
      ctx.lineTo(r * 0.22, 0.02 * r);
      ctx.lineTo(r * 0.64, -r * 0.35);
      ctx.lineTo(r * 0.64, r * 0.56);
      ctx.closePath();
      ctx.stroke();
    },
    arrow(ctx, r) {
      ctx.lineWidth = r * 0.18;
      ctx.beginPath();
      ctx.moveTo(-r * 0.64, r * 0.54);
      ctx.lineTo(r * 0.54, -r * 0.54);
      ctx.moveTo(-r * 0.05, -r * 0.54);
      ctx.lineTo(r * 0.54, -r * 0.54);
      ctx.lineTo(r * 0.54, r * 0.05);
      ctx.stroke();
    },
  };

  /**
   * Draws a soft rounded-corner semiotic plaque onto cotton paper via `multiply`,
   * with paper-knockout icon & monospace classification code.
   */
  function drawPlaque(ctx, spec, opts) {
    const o = opts || {};
    const v = global.RetroPress.getVariant(o.variantIdx || 0);
    const drum = spec.drum || "blue";
    const fillHex = drum === "red" ? v.red[1]
      : drum === "grey" ? v.grey[2]
      : drum === "charcoal" ? v.charcoal
      : v.blue[1];
    const off = (o.offsets && o.offsets[drum]) || { x: 0, y: 0 };

    const x = spec.x + off.x;
    const y = spec.y + off.y;
    const w = spec.w || 156;
    const h = spec.h || 54;
    const rad = spec.radius !== undefined ? spec.radius : 10;

    ctx.save();
    ctx.globalCompositeOperation = "multiply";
    ctx.globalAlpha = spec.alpha !== undefined ? spec.alpha : 0.94;

    roundedRectPath(ctx, x, y, w, h, rad);
    ctx.fillStyle = fillHex;
    ctx.fill();

    // Inner hairline paper-knockout keyline
    ctx.globalCompositeOperation = "source-over";
    ctx.strokeStyle = v.paper;
    ctx.fillStyle = v.paper;
    ctx.lineWidth = 1.5;
    ctx.globalAlpha = 0.88;
    roundedRectPath(ctx, x + 4.5, y + 4.5, w - 9, h - 9, Math.max(4, rad - 3.5));
    ctx.stroke();

    // Icon badge on left
    const iconFn = ICONS[spec.icon] || ICONS.orbit;
    const iconR = Math.min(h * 0.27, 16);
    ctx.save();
    ctx.translate(x + h * 0.5, y + h * 0.5);
    ctx.globalAlpha = 0.95;
    ctx.lineCap = "round";
    ctx.lineJoin = "round";
    iconFn(ctx, iconR);
    ctx.restore();

    // Vertical divider hairline
    ctx.globalAlpha = 0.55;
    ctx.beginPath();
    ctx.moveTo(x + h * 0.92, y + 10);
    ctx.lineTo(x + h * 0.92, y + h - 10);
    ctx.stroke();

    // Monospace classification code + optional subtitle
    const tx = x + h * 1.08;
    ctx.globalAlpha = 0.96;
    ctx.textAlign = "left";
    ctx.textBaseline = "middle";
    const mainSz = Math.max(11, Math.round(h * 0.25));
    ctx.font = `700 ${mainSz}px "Menlo", "SF Mono", ui-monospace, monospace`;
    if (spec.sub) {
      ctx.fillText(spec.code || "FIG. 01", tx, y + h * 0.36);
      ctx.globalAlpha = 0.82;
      ctx.font = `500 ${Math.max(9.5, Math.round(h * 0.18))}px "Menlo", "SF Mono", ui-monospace, monospace`;
      ctx.fillText(spec.sub, tx, y + h * 0.68);
    } else {
      ctx.fillText(spec.code || "FIG. 01", tx, y + h * 0.51);
    }
    ctx.restore();
  }

  /**
   * Draws flat Kandinsky / Paul Rand 2D datum shapes on the cotton sheet
   * BEFORE the 3D press pass so 3D volumes overprint right across them.
   */
  function drawDatums(ctx, datums, rect, opts) {
    if (!Array.isArray(datums) || !datums.length) return;
    const o = opts || {};
    const v = global.RetroPress.getVariant(o.variantIdx || 0);
    const offsets = o.offsets || {};

    ctx.save();
    ctx.globalCompositeOperation = "multiply";
    for (const d of datums) {
      const drum = d.drum || "grey";
      const off = offsets[drum] || { x: 0, y: 0 };
      const col = drum === "red" ? v.red[0]
        : drum === "blue" ? v.blue[0]
        : drum === "charcoal" ? v.charcoal
        : v.grey[0];
      ctx.fillStyle = col;
      ctx.strokeStyle = col;
      ctx.globalAlpha = d.alpha !== undefined ? d.alpha : 0.72;

      const x = rect.x + (d.x || 0) * rect.w + off.x;
      const y = rect.y + (d.y || 0) * rect.h + off.y;
      if (d.type === "circle") {
        const r = (d.r || 0.12) * Math.min(rect.w, rect.h);
        ctx.beginPath();
        ctx.arc(x, y, r, 0, Math.PI * 2);
        if (d.stroke) { ctx.lineWidth = d.stroke; ctx.stroke(); }
        else ctx.fill();
      } else if (d.type === "rect") {
        const rw = (d.w || 0.2) * rect.w;
        const rh = (d.h || 0.1) * rect.h;
        if (d.stroke) { ctx.lineWidth = d.stroke; ctx.strokeRect(x, y, rw, rh); }
        else ctx.fillRect(x, y, rw, rh);
      } else if (d.type === "rule") {
        ctx.lineWidth = d.width || 1.25;
        ctx.beginPath();
        ctx.moveTo(x, y);
        ctx.lineTo(rect.x + (d.x2 || 0) * rect.w + off.x, rect.y + (d.y2 || 0) * rect.h + off.y);
        ctx.stroke();
      } else if (d.type === "crosshair") {
        const s = (d.r || 0.025) * Math.min(rect.w, rect.h);
        ctx.lineWidth = 1.2;
        ctx.beginPath();
        ctx.moveTo(x - s, y); ctx.lineTo(x + s, y);
        ctx.moveTo(x, y - s); ctx.lineTo(x, y + s);
        ctx.stroke();
      }
    }
    ctx.restore();
  }

  /**
   * Glazes any transparent diagram PNG onto cotton paper via `multiply`.
   */
  function drawPlateImage(ctx, img, x, y, w, h, alpha) {
    if (!img || !img.complete || !img.naturalWidth) return;
    ctx.save();
    ctx.globalCompositeOperation = "multiply";
    ctx.globalAlpha = alpha !== undefined ? alpha : 0.72;
    ctx.drawImage(img, x, y, w, h);
    ctx.restore();
  }

  global.RetroPlaques = {
    ICONS,
    drawPlaque,
    drawDatums,
    drawPlateImage,
  };
})(window);
