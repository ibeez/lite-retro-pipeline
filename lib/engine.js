/**
 * Lite Retro Pipeline — Declarative Runtime & Live Preview (window.RetroEngine)
 *
 * Drives any 3D, 2D, or poster piece from a concise declarative spec with a
 * custom Canvas 2D escape hatch (`customDraw(ctx, state)`).
 *
 * Fixed, predictable press settings (no self-mutating state, no external branding):
 *  - Smooth 30/60fps motion with 10fps cotton-paper tooth OR optional 12fps stepped sheets
 *  - Deterministic headless-Chrome export driver (`?export=1`) with held-sheet dedup
 *  - Interactive Preview Toolbar (play/pause, format, layout, shading, paper stock,
 *    cadence, drum slip, manual beat kick, and 1-click PNG plate snapshot)
 */
(function (global) {
  "use strict";

  const SHADE_MODES = ["hybrid", "printlines", "ascii"];
  const FORMAT_ORDER = ["square", "reel", "vertical", "wide", "poster", "spread"];

  function parseQuery() {
    const p = new URLSearchParams(window.location.search);
    return {
      exportMode: p.get("export") === "1",
      stillMode:  p.get("still") === "1",
      clean:      p.get("clean") === "1" || p.get("export") === "1",
      format:     p.get("format"),
      layout:     p.get("layout"),
      shade:      p.get("shade"),
      fps:        p.get("fps") ? parseInt(p.get("fps"), 10) : null,
      sheetFps:   p.get("sheetFps") ? parseFloat(p.get("sheetFps")) : null,
      smooth:     p.has("smooth") ? p.get("smooth") === "1" : null,
      duration:   p.get("duration") ? parseFloat(p.get("duration")) : null,
      seed:       p.get("seed") ? parseInt(p.get("seed"), 10) : null,
      variant:    p.get("variant") ? parseInt(p.get("variant"), 10) : null,
      t:          p.has("t") ? parseFloat(p.get("t")) : null,
    };
  }

  function quantizeSheet(timeSec, sheetFps, beats, smoothMode, paperFps) {
    if (smoothMode) {
      const pIdx = Math.floor(timeSec * (paperFps || 10));
      return {
        sheetIdx: Math.floor(timeSec * 30),
        paperIdx: pIdx,
        sheetTime: timeSec,
        key: `s_${Math.round(timeSec * 1000)}`,
      };
    }
    const fps = sheetFps || 12;
    const baseIdx = Math.floor(timeSec * fps + 1e-6);
    let sheetTime = baseIdx / fps;
    let beatTag = -1;

    if (Array.isArray(beats) && beats.length) {
      for (let i = 0; i < beats.length; i++) {
        const bt = typeof beats[i] === "number" ? beats[i] : beats[i].t;
        if (bt <= timeSec + 1e-4 && bt > sheetTime + 0.008) {
          sheetTime = bt;
          beatTag = i;
        }
      }
    }
    const sheetIdx = baseIdx + (beatTag >= 0 ? 1 : 0);
    return { sheetIdx, paperIdx: sheetIdx, sheetTime, key: `${baseIdx}_${beatTag}` };
  }

  function injectStyles() {
    if (document.getElementById("retro-engine-css")) return;
    const style = document.createElement("style");
    style.id = "retro-engine-css";
    style.textContent = `
      * { box-sizing: border-box; margin: 0; padding: 0; }
      html, body {
        width: 100%; height: 100%; overflow: hidden;
        background: #23211e;
        display: flex; align-items: center; justify-content: center;
        font-family: -apple-system, BlinkMacSystemFont, "Helvetica Neue", Helvetica, Arial, sans-serif;
        user-select: none;
      }
      body.retro-export { background: #F5F2EC; }
      #retro-stage-wrap {
        position: relative;
        box-shadow: 0 26px 84px rgba(0,0,0,0.48);
        background: #F5F2EC;
        line-height: 0;
      }
      body.retro-export #retro-stage-wrap { box-shadow: none; width: 100vw; height: 100vh; }
      #retro-stage { display: block; width: 100%; height: 100%; }
      #retro-hud {
        position: fixed; left: 50%; transform: translateX(-50%); bottom: 14px; z-index: 40;
        display: flex; align-items: center; gap: 6px; flex-wrap: wrap; justify-content: center;
        background: rgba(31, 30, 28, 0.93);
        border: 1px solid rgba(255,255,255,0.13);
        border-radius: 999px; padding: 7px 14px;
        backdrop-filter: blur(14px);
        max-width: calc(100vw - 24px);
      }
      body.retro-clean #retro-hud { display: none; }
      #retro-hud button {
        background: rgba(255,255,255,0.10); color: #F3ECE0; border: none;
        border-radius: 999px; padding: 5px 10px; cursor: pointer;
        font: 600 10.5px/1 "Menlo", "SF Mono", ui-monospace, monospace;
        letter-spacing: 0.03em; transition: background 0.12s;
      }
      #retro-hud button:hover { background: rgba(255,255,255,0.20); }
      #retro-hud button.on-red { background: #F15C5A; color: #fffdf8; }
      #retro-hud button.on-blue { background: #5A9BE0; color: #fffdf8; }
      #retro-hud label {
        display: flex; align-items: center; gap: 5px;
        font: 600 10px/1 "Menlo", "SF Mono", ui-monospace, monospace;
        color: rgba(243,236,224,0.78);
      }
      #retro-hud input[type=range] { width: 58px; accent-color: #F15C5A; cursor: pointer; }
      #retro-time {
        font: 500 10.5px/1 "Menlo", "SF Mono", ui-monospace, monospace;
        color: rgba(243,236,224,0.68); min-width: 68px; text-align: right;
      }
    `;
    document.head.appendChild(style);
  }

  function mount(spec) {
    injectStyles();
    const q = parseQuery();
    if (q.clean) document.body.classList.add("retro-clean");
    if (q.exportMode) document.body.classList.add("retro-export");

    let wrap = document.getElementById("retro-stage-wrap");
    if (!wrap) {
      wrap = document.createElement("div");
      wrap.id = "retro-stage-wrap";
      document.body.appendChild(wrap);
    }
    let canvas = document.getElementById("retro-stage");
    if (!canvas) {
      canvas = document.createElement("canvas");
      canvas.id = "retro-stage";
      wrap.appendChild(canvas);
    }
    const ctx = canvas.getContext("2d", { alpha: false });
    const defs = global.RetroPress.DEFAULTS;

    const state = {
      spec,
      format:         q.format || spec.format || "reel",
      layout:         q.layout || spec.layout || "full",
      shadeMode:      q.shade || spec.shading || defs.shadeMode,
      sheetFps:       q.sheetFps || spec.sheetFps || defs.sheetFps,
      paperFps:       spec.paperFps || defs.paperFps,
      smooth:         q.smooth !== null ? q.smooth : (spec.smooth !== undefined ? spec.smooth : defs.smooth),
      misreg:         spec.misreg !== undefined ? spec.misreg : defs.misreg,
      printlinePitch: spec.printlinePitch || defs.printlinePitch,
      asciiScale:     spec.asciiScale || defs.asciiScale,
      shadowAlpha:    spec.shadowAlpha || defs.shadowAlpha,
      duration:       q.duration || spec.duration || 10.0,
      seed:           q.seed !== null ? q.seed : (spec.seed || 1974),
      variantIdx:     q.variant !== null ? q.variant : (spec.variantIdx !== undefined ? spec.variantIdx : defs.variantIdx),
      playing:        !q.exportMode && !spec.static && q.t === null,
      staticMode:     Boolean(spec.static || q.stillMode),
      time:           q.t !== null ? q.t : (spec.static ? (spec.posterTime || 0.0) : 0),
      manualBeats:    [],
      paperCache:     null,
      gl3d:           null,
      flock:          null,
      flock2d:        null,
      proj2d:         null,
      footage:        null,
      plateImgs:      new Map(),
    };

    // Preload optional transparent PNG diagram plates
    const plateList = Array.isArray(spec.plates) ? spec.plates : [];
    for (const p of plateList) {
      const img = new Image();
      img.src = p.src;
      state.plateImgs.set(p.src, img);
    }

    // Preload optional offset-printed footage
    if (spec.footage && spec.footage.src && global.RetroFootage) {
      state.footage = new global.RetroFootage.FootagePlate(spec.footage.src, spec.footage);
    }

    // Optional live preview music track
    let audioEl = null;
    if (!q.exportMode && spec.audio) {
      audioEl = new Audio(spec.audio);
      audioEl.loop = true;
    }

    function rebuildStage() {
      const fmt = global.RetroPress.FORMATS[state.format] || global.RetroPress.FORMATS.reel;
      canvas.width = fmt.w;
      canvas.height = fmt.h;
      if (!q.exportMode) {
        const availW = window.innerWidth - 36;
        const availH = window.innerHeight - 86;
        const scale = Math.min(availW / fmt.w, availH / fmt.h);
        wrap.style.width = `${Math.round(fmt.w * scale)}px`;
        wrap.style.height = `${Math.round(fmt.h * scale)}px`;
      }
      state.paperCache = new global.RetroPress.PaperCache(fmt.w, fmt.h, state.variantIdx, state.seed);
      const needs3D = Boolean(spec.shapes || spec.boids);
      if (needs3D && !state.gl3d && global.RetroGL3D) {
        state.gl3d = new global.RetroGL3D.RetroGL3D(fmt.w, fmt.h);
      }
      if (spec.boids && global.RetroBoids) {
        state.flock = new global.RetroBoids.Flock({
          ...spec.boids,
          seed: state.seed + 5427,
          beats: spec.beats || [],
        });
      }
      if (spec.boids2d && global.RetroStage2D) {
        state.flock2d = new global.RetroStage2D.Flock2D({
          ...spec.boids2d,
          seed: state.seed + 6103,
          beats: spec.beats || [],
        });
      }
    }

    function allBeats() {
      return (spec.beats || []).concat(state.manualBeats);
    }

    async function renderFrameAt(timeSec, overrides) {
      const o = overrides || {};
      const fmt = global.RetroPress.FORMATS[state.format] || global.RetroPress.FORMATS.reel;
      const w = canvas.width, h = canvas.height;
      const beats = allBeats();
      const qSheet = quantizeSheet(timeSec, state.sheetFps, beats, state.smooth, state.paperFps);
      const t = qSheet.sheetTime;
      const sheetIdx = qSheet.sheetIdx;
      const paperIdx = qSheet.paperIdx !== undefined ? qSheet.paperIdx : sheetIdx;

      const variantIdx = o.variantIdx !== undefined ? o.variantIdx : state.variantIdx;
      const shadeMode = o.shadeMode || state.shadeMode;
      const misreg = o.misreg !== undefined ? o.misreg : state.misreg;
      const printlinePitch = o.printlinePitch !== undefined ? o.printlinePitch : state.printlinePitch;
      const asciiScale = o.asciiScale !== undefined ? o.asciiScale : state.asciiScale;
      const shadowAlpha = o.shadowAlpha !== undefined ? o.shadowAlpha : state.shadowAlpha;
      const seed = o.seed !== undefined ? o.seed : state.seed;

      if (state.footage) {
        await state.footage.seekTo(t + (spec.footage.offset || 0));
      }

      // 1. Warm cotton paper base sheet
      const paperCanvas = (o.paperCache || state.paperCache).get(paperIdx);
      ctx.globalCompositeOperation = "source-over";
      ctx.globalAlpha = 1;
      ctx.drawImage(paperCanvas, 0, 0, w, h);

      const rect = global.RetroPress.getPlateRect(w, h, state.layout);
      const offsets = global.RetroPress.computeDrumOffsets(misreg, t, beats, paperIdx, seed);

      if (state.layout === "sheet") {
        ctx.save();
        ctx.globalCompositeOperation = "multiply";
        ctx.strokeStyle = global.RetroPress.getVariant(variantIdx).charcoal;
        ctx.globalAlpha = 0.22;
        ctx.lineWidth = 1.25;
        ctx.strokeRect(rect.x, rect.y, rect.w, rect.h);
        ctx.restore();
      }

      // 2. Flat 2D Datums (behind 3D solids so 3D overprints them)
      const datums = typeof spec.datums === "function" ? spec.datums(t, rect, state) : spec.datums;
      if (datums && global.RetroPlaques) {
        global.RetroPlaques.drawDatums(ctx, datums, rect, { variantIdx, offsets });
      }

      // 3. Optional Transparent Diagram Plates (multiply glazed onto paper)
      if (plateList.length && global.RetroPlaques) {
        for (const p of plateList) {
          const img = state.plateImgs.get(p.src);
          const px = rect.x + (p.x || 0) * rect.w;
          const py = rect.y + (p.y || 0) * rect.h;
          const pw = (p.w || 0.28) * rect.w;
          const ph = (p.h || 0.28) * rect.h;
          global.RetroPlaques.drawPlateImage(ctx, img, px, py, pw, ph, p.alpha);
        }
      }

      // 4. Optional Offset-Printed Real Footage Plate (halftone or 4-drum ASCII rotoscope)
      if (state.footage && spec.footage) {
        const fb = typeof spec.footage.box === "function"
          ? spec.footage.box(t, rect)
          : (spec.footage.box || { x: 0.08, y: 0.12, w: 0.42, h: 0.34, radius: 10, drum: "blue" });
        const fBox = {
          ...spec.footage,
          ...fb,
          x: rect.x + fb.x * rect.w,
          y: rect.y + fb.y * rect.h,
          w: fb.w * rect.w,
          h: fb.h * rect.h,
          radius: fb.radius || 0,
          drum: fb.drum || "blue",
          alpha: fb.alpha,
        };
        if (spec.footage.mode === "ascii" && typeof state.footage.drawAsciiRotoscope === "function") {
          state.footage.drawAsciiRotoscope(ctx, fBox, {
            variantIdx, offsets, shadeMode, timeSec: t, sheetIdx, duration: state.duration,
          });
        } else {
          state.footage.draw(ctx, fBox, { variantIdx, offsets });
        }
      }

      // 5. Solid Lineless WebGL 3D Solids + Coupled 3D BOIDS
      const rawShapes = typeof spec.shapes === "function" ? spec.shapes(t, state) : (spec.shapes || []);
      const items = rawShapes.slice();
      if (state.flock) {
        const flockItems = state.flock.atTime(t);
        for (let i = 0; i < flockItems.length; i++) items.push(flockItems[i]);
      }

      if (items.length && state.gl3d) {
        let cam;
        if (typeof spec.camera === "function") {
          cam = spec.camera(t, fmt, state);
        } else {
          const c = spec.camera || {};
          cam = global.RetroGL3D.orbitCamera({
            t,
            startAngle: c.startAngle || 0.45,
            speed: c.speed !== undefined ? c.speed : 0.32,
            radius: c.radius || 22,
            height: c.height || 7.2,
            target: c.target || [0, 2.2, 0],
            fov: (c.fov || 34) + (state.layout === "full" ? fmt.fovBoost : 0),
          });
        }
        state.gl3d.renderToPress(ctx, rect, {
          camera: cam,
          lightDir: spec.lightDir || [0.58, 0.84, 0.44],
          floorY: spec.floorY !== undefined ? spec.floorY : 0,
          items,
          shadeMode,
          variantIdx,
          offsets,
          sheetIdx,
          printlinePitch,
          asciiScale,
          shadowAlpha,
          castShadows: spec.castShadows !== false,
        });
      }

      // 5B. Full 2D Press Stage (shapes, schematics, 2D BOIDS, kinetic type)
      state.proj2d = null;
      if (global.RetroStage2D && (spec.shapes2d || spec.schematics || spec.type2d || state.flock2d)) {
        const shapes2d = typeof spec.shapes2d === "function" ? spec.shapes2d(t, rect, state) : (spec.shapes2d || []);
        const schematics = typeof spec.schematics === "function" ? spec.schematics(t, rect, state) : (spec.schematics || []);
        const type2d = typeof spec.type2d === "function" ? spec.type2d(t, rect, state) : (spec.type2d || []);
        const camera2d = typeof spec.camera2d === "function" ? spec.camera2d(t, fmt, state) : (spec.camera2d || {});
        state.proj2d = global.RetroStage2D.renderToPress(ctx, rect, {
          t,
          shapes2d,
          schematics,
          type2d,
          flock2d: state.flock2d,
          camera2d,
          variantIdx,
          offsets,
          shadeMode,
          printlinePitch,
          asciiScale,
        });
      }

      // 6. Optional Semiotic Plaques
      const plaques = typeof spec.plaques === "function" ? spec.plaques(t, rect, state) : (spec.plaques || []);
      if (plaques.length && global.RetroPlaques) {
        const sc = Math.min(rect.w, rect.h) / 1080;
        for (const pl of plaques) {
          if (pl.start !== undefined && t < pl.start) continue;
          if (pl.end !== undefined && t > pl.end) continue;
          global.RetroPlaques.drawPlaque(ctx, {
            ...pl,
            x: rect.x + pl.x * rect.w,
            y: rect.y + pl.y * rect.h,
            w: (pl.w || 184) * sc,
            h: (pl.h || 56) * sc,
            radius: (pl.radius !== undefined ? pl.radius : 10) * sc,
          }, { variantIdx, offsets });
        }
      }

      // 7. Optional IBM Teleprinter / Word-Shape ASCII Plates
      const asciis = typeof spec.ascii === "function" ? spec.ascii(t, rect, state) : (spec.ascii || []);
      if (asciis.length && global.RetroASCII) {
        const sc = Math.min(rect.w, rect.h) / 1080;
        for (const a of asciis) {
          if (a.start !== undefined && t < a.start) continue;
          if (a.end !== undefined && t > a.end) continue;
          const resolved = {
            ...a,
            x: rect.x + (a.x || 0.05) * rect.w,
            y: rect.y + (a.y || 0.08) * rect.h,
            size: Math.round((a.size || 14) * sc),
          };
          if (a.kind === "wordShape") global.RetroASCII.drawWordShape(ctx, resolved, { variantIdx, offsets });
          else global.RetroASCII.drawTeleprinter(ctx, resolved, t, { variantIdx, offsets, beats });
        }
      }

      // 8. Custom JS Escape Hatch
      if (typeof spec.customDraw === "function") {
        spec.customDraw(ctx, { t, timeSec, sheetIdx, rect, offsets, variantIdx, gl3d: state.gl3d, proj2d: state.proj2d, state });
      }

      // 9. Physical ink pinholes & offset roller drag finish
      global.RetroPress.applyRollerFinish(ctx, w, h, paperIdx, seed, global.RetroPress.getVariant(variantIdx).paper);

      // 10. Press Proof Chrome (no brand footer unless spec.footer is a custom string)
      global.RetroPress.drawPressChrome(ctx, w, h, {
        variantIdx,
        offsets,
        sheetIdx,
        specLabel: spec.specLabel || "",
        chrome: spec.chrome !== false,
        footer: typeof spec.footer === "string" ? spec.footer : "",
        sheetCounter: spec.sheetCounter !== false,
      });

      return qSheet;
    }

    // ── Interactive Preview Toolbar ───────────────────────────────────────────
    function buildHUD() {
      if (q.clean) return;
      const curStock = global.RetroPress.getVariant(state.variantIdx).name;
      const hud = document.createElement("div");
      hud.id = "retro-hud";
      hud.innerHTML = `
        <button id="r-play">${state.playing ? "Pause" : "Play"}</button>
        <button id="r-fmt" class="on-blue">${global.RetroPress.FORMATS[state.format].label}</button>
        <button id="r-layout">Layout: ${state.layout}</button>
        <button id="r-shade" class="on-red">Shade: ${state.shadeMode}</button>
        <button id="r-stock">Stock: ${curStock}</button>
        <button id="r-fps" class="${state.smooth ? "on-blue" : "on-red"}">${state.smooth ? "Smooth 30/60" : "12fps Press"}</button>
        <label>Slip <input id="r-slip" type="range" min="0" max="6" step="0.5" value="${state.misreg}" /></label>
        <button id="r-kick" title="Fire a drumbeat slip + boids scatter">Beat Kick</button>
        <button id="r-snap" title="Download current frame as PNG">Snap Plate</button>
        <span id="retro-time">0.00 / ${state.duration.toFixed(1)}s</span>
      `;
      document.body.appendChild(hud);

      const btnPlay = hud.querySelector("#r-play");
      const btnFmt = hud.querySelector("#r-fmt");
      const btnLayout = hud.querySelector("#r-layout");
      const btnShade = hud.querySelector("#r-shade");
      const btnStock = hud.querySelector("#r-stock");
      const btnFps = hud.querySelector("#r-fps");
      const rngSlip = hud.querySelector("#r-slip");
      const btnKick = hud.querySelector("#r-kick");
      const btnSnap = hud.querySelector("#r-snap");

      btnPlay.onclick = () => {
        state.playing = !state.playing;
        btnPlay.textContent = state.playing ? "Pause" : "Play";
        if (audioEl) {
          if (state.playing) { audioEl.currentTime = state.time; audioEl.play().catch(() => {}); }
          else audioEl.pause();
        }
      };

      btnFmt.onclick = () => {
        const idx = (FORMAT_ORDER.indexOf(state.format) + 1) % FORMAT_ORDER.length;
        state.format = FORMAT_ORDER[idx];
        btnFmt.textContent = global.RetroPress.FORMATS[state.format].label;
        rebuildStage();
        renderFrameAt(state.time);
      };

      btnLayout.onclick = () => {
        state.layout = state.layout === "full" ? "sheet" : "full";
        btnLayout.textContent = `Layout: ${state.layout}`;
        renderFrameAt(state.time);
      };

      btnShade.onclick = () => {
        const idx = (SHADE_MODES.indexOf(state.shadeMode) + 1) % SHADE_MODES.length;
        state.shadeMode = SHADE_MODES[idx];
        btnShade.textContent = `Shade: ${state.shadeMode}`;
        renderFrameAt(state.time);
      };

      btnStock.onclick = () => {
        state.variantIdx = (state.variantIdx + 1) % global.RetroPress.STOCKS.length;
        btnStock.textContent = `Stock: ${global.RetroPress.getVariant(state.variantIdx).name}`;
        rebuildStage();
        renderFrameAt(state.time);
      };

      btnFps.onclick = () => {
        state.smooth = !state.smooth;
        btnFps.textContent = state.smooth ? "Smooth 30/60" : "12fps Press";
        btnFps.classList.toggle("on-red", !state.smooth);
        btnFps.classList.toggle("on-blue", state.smooth);
        renderFrameAt(state.time);
      };

      rngSlip.oninput = () => {
        state.misreg = parseFloat(rngSlip.value);
        renderFrameAt(state.time);
      };

      btnKick.onclick = () => {
        state.manualBeats.push({ t: state.time, strength: 1.25 });
        if (state.flock) state.flock.beats = allBeats();
        if (state.flock2d) state.flock2d.beats = allBeats();
        renderFrameAt(state.time);
      };

      btnSnap.onclick = () => {
        global.RetroPress.snapshotPlate(canvas, `${(spec.slug || "retro")}-${state.format}-plate.png`);
      };
    }

    // ── Deterministic Headless Chrome Export Driver (`?export=1`) ─────────────
    async function runExportLoop() {
      const exportFps = q.fps || 30;
      const totalFrames = Math.max(1, Math.round(state.duration * exportFps));
      let lastKey = null;
      let lastSrcFi = 0;

      const postLog = (msg) => fetch("/log", { method: "POST", body: msg }).catch(() => {});
      await postLog(`Export start: ${canvas.width}x${canvas.height} · ${q.stillMode ? "1 still frame" : totalFrames + " frames @ " + exportFps + "fps"}`);

      const postWithRetry = async (url, body) => {
        for (let attempt = 0; attempt < 4; attempt++) {
          try {
            const res = await fetch(url, { method: "POST", body });
            if (res.ok) return;
          } catch (e) {
            if (attempt === 3) throw e;
          }
          await new Promise((r) => setTimeout(r, 60 * (attempt + 1)));
        }
      };

      if (q.stillMode) {
        await renderFrameAt(state.time);
        const b64 = canvas.toDataURL("image/png").split(",")[1];
        await postWithRetry("/frame-b64/0", b64);
        await fetch("/done", { method: "POST" });
        return;
      }

      let curFi = 0;
      try {
        for (let fi = 0; fi < totalFrames; fi++) {
          curFi = fi;
          const t = fi / exportFps;
          const qSheet = quantizeSheet(t, state.sheetFps, allBeats(), state.smooth, state.paperFps);

          if (lastKey !== null && qSheet.key === lastKey) {
            await postWithRetry(`/dup/${fi}/${lastSrcFi}`);
            continue;
          }

          await renderFrameAt(t);
          const b64 = canvas.toDataURL("image/png").split(",")[1];
          await postWithRetry(`/frame-b64/${fi}`, b64);
          lastKey = qSheet.key;
          lastSrcFi = fi;
        }
      } catch (err) {
        await postLog(`EXPORT ERROR at fi=${curFi}: ${err && err.stack ? err.stack : err}`);
        await fetch("/done", { method: "POST" }).catch(() => {});
        throw err;
      }

      await fetch("/done", { method: "POST" });
    }

    global.__RETRO_STATE = state;
    global.__RETRO_RENDER_AT = renderFrameAt;

    rebuildStage();
    buildHUD();
    window.addEventListener("resize", () => { if (!q.exportMode) rebuildStage(); });

    if (q.exportMode) {
      setTimeout(() => { runExportLoop(); }, 120);
      return state;
    }

    let lastTs = performance.now();
    const timeLbl = document.getElementById("retro-time");
    async function tick(now) {
      const dt = Math.min(0.1, (now - lastTs) / 1000);
      lastTs = now;
      if (state.playing) {
        state.time = (state.time + dt) % state.duration;
      }
      await renderFrameAt(state.time);
      if (timeLbl) timeLbl.textContent = `${state.time.toFixed(2)} / ${state.duration.toFixed(1)}s`;
      requestAnimationFrame(tick);
    }
    requestAnimationFrame(tick);
    return state;
  }

  global.RetroEngine = { mount };
})(window);
