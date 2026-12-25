/**
 * Lite Retro Pipeline — Coupled 3D Reynolds BOIDS Flock (window.RetroBoids)
 * Strictly geometric 3D folded-wing darts with deterministic fixed-timestep
 * simulation, 3D obstacle avoidance (pillars, spheres, domes), and beat-reactive
 * shockwave scatter impulses.
 */
(function (global) {
  "use strict";

  class Flock {
    constructor(opts) {
      const o = opts || {};
      const defs = (global.RetroPress && global.RetroPress.DEFAULTS) || {};
      this.count = o.count || defs.boids3dCount || 12;
      this.seed = o.seed || 7401;
      this.bounds = o.bounds || { x: 9.5, yMin: 1.6, yMax: 9.5, z: 9.5 };
      this.center = o.center || [0, 5.2, 0];
      this.maxSpeed = o.maxSpeed || 5.4;
      this.minSpeed = o.minSpeed || 2.5;
      this.drum = o.drum || "charcoal";
      this.accentDrum = o.accentDrum || "red";
      this.accentRatio = o.accentRatio !== undefined ? o.accentRatio : 0.22;
      this.scale = o.scale || 0.42;
      this.obstacles = o.obstacles || [];
      this.beats = o.beats || [];
      this.dt = 1 / 30;
      this.reset();
    }

    reset() {
      const rng = global.RetroPress.mulberry32(this.seed);
      this.agents = [];
      for (let i = 0; i < this.count; i++) {
        const ang = rng() * Math.PI * 2;
        const rad = 3.2 + rng() * 5.2;
        const y = this.bounds.yMin + 1.0 + rng() * (this.bounds.yMax - this.bounds.yMin - 2.0);
        const spd = this.minSpeed + rng() * (this.maxSpeed - this.minSpeed);
        this.agents.push({
          pos: [this.center[0] + Math.cos(ang) * rad, y, this.center[2] + Math.sin(ang) * rad],
          vel: [-Math.sin(ang) * spd, (rng() - 0.5) * 1.1, Math.cos(ang) * spd],
          drum: rng() < this.accentRatio ? this.accentDrum : this.drum,
          size: this.scale * (0.82 + rng() * 0.36),
        });
      }
      this.simStep = 0;
    }

    _stepOnce(stepIdx) {
      const t = stepIdx * this.dt;
      const n = this.agents.length;
      const dt = this.dt;

      let beatBurst = 0;
      for (let i = 0; i < this.beats.length; i++) {
        const bt = typeof this.beats[i] === "number" ? this.beats[i] : this.beats[i].t;
        if (Math.abs(t - bt) < dt * 0.6) {
          beatBurst = Math.max(beatBurst, typeof this.beats[i] === "number" ? 1.0 : (this.beats[i].strength || 1.0));
        }
      }

      const attr = [
        this.center[0] + Math.cos(t * 0.55) * 4.4,
        this.center[1] + Math.sin(t * 0.8) * 1.4,
        this.center[2] + Math.sin(t * 0.55) * 4.4,
      ];

      for (let i = 0; i < n; i++) {
        const a = this.agents[i];
        let sx = 0, sy = 0, sz = 0;
        let ax = 0, ay = 0, az = 0;
        let cx = 0, cy = 0, cz = 0;
        let neighbors = 0;

        for (let j = 0; j < n; j++) {
          if (i === j) continue;
          const b = this.agents[j];
          const dx = b.pos[0] - a.pos[0];
          const dy = b.pos[1] - a.pos[1];
          const dz = b.pos[2] - a.pos[2];
          const d2 = dx * dx + dy * dy + dz * dz;
          if (d2 > 0.0001 && d2 < 9.5) {
            neighbors++;
            ax += b.vel[0]; ay += b.vel[1]; az += b.vel[2];
            cx += b.pos[0]; cy += b.pos[1]; cz += b.pos[2];
            if (d2 < 2.2) {
              const inv = 1 / Math.sqrt(d2);
              sx -= dx * inv * inv;
              sy -= dy * inv * inv;
              sz -= dz * inv * inv;
            }
          }
        }

        let fx = sx * 3.1;
        let fy = sy * 3.1;
        let fz = sz * 3.1;

        if (neighbors > 0) {
          fx += (ax / neighbors - a.vel[0]) * 1.15;
          fy += (ay / neighbors - a.vel[1]) * 1.15;
          fz += (az / neighbors - a.vel[2]) * 1.15;
          fx += (cx / neighbors - a.pos[0]) * 0.65;
          fy += (cy / neighbors - a.pos[1]) * 0.65;
          fz += (cz / neighbors - a.pos[2]) * 0.65;
        }

        const toAx = attr[0] - a.pos[0];
        const toAy = attr[1] - a.pos[1];
        const toAz = attr[2] - a.pos[2];
        fx += toAx * 0.42 - toAz * 0.36;
        fy += toAy * 0.55;
        fz += toAz * 0.42 + toAx * 0.36;

        for (let k = 0; k < this.obstacles.length; k++) {
          const ob = this.obstacles[k];
          const dx = a.pos[0] - ob.pos[0];
          const dy = ob.pillar ? 0 : (a.pos[1] - ob.pos[1]);
          const dz = a.pos[2] - ob.pos[2];
          const d = Math.hypot(dx, dy, dz) || 0.01;
          const safe = (ob.r || 2.0) + 1.45;
          if (d < safe) {
            const push = ((safe - d) / safe) * 14.0;
            fx += (dx / d) * push;
            fy += (dy / d) * push;
            fz += (dz / d) * push;
          }
        }

        if (beatBurst > 0) {
          const rx = a.pos[0] - this.center[0];
          const rz = a.pos[2] - this.center[2];
          const rl = Math.hypot(rx, rz) || 1;
          fx += (rx / rl) * 28.0 * beatBurst;
          fy += 11.0 * beatBurst;
          fz += (rz / rl) * 28.0 * beatBurst;
        }

        const maxX = this.center[0] + this.bounds.x;
        const minX = this.center[0] - this.bounds.x;
        const maxZ = this.center[2] + this.bounds.z;
        const minZ = this.center[2] - this.bounds.z;
        if (a.pos[0] > maxX) fx -= (a.pos[0] - maxX) * 3.5;
        if (a.pos[0] < minX) fx -= (a.pos[0] - minX) * 3.5;
        if (a.pos[2] > maxZ) fz -= (a.pos[2] - maxZ) * 3.5;
        if (a.pos[2] < minZ) fz -= (a.pos[2] - minZ) * 3.5;
        if (a.pos[1] < this.bounds.yMin) fy += (this.bounds.yMin - a.pos[1]) * 4.5;
        if (a.pos[1] > this.bounds.yMax) fy -= (a.pos[1] - this.bounds.yMax) * 4.5;

        a.vel[0] += fx * dt;
        a.vel[1] += fy * dt;
        a.vel[2] += fz * dt;

        const sp = Math.hypot(a.vel[0], a.vel[1], a.vel[2]) || 0.01;
        const clamped = Math.max(this.minSpeed, Math.min(this.maxSpeed * (beatBurst > 0 ? 1.45 : 1), sp));
        a.vel[0] = (a.vel[0] / sp) * clamped;
        a.vel[1] = (a.vel[1] / sp) * clamped;
        a.vel[2] = (a.vel[2] / sp) * clamped;

        a.pos[0] += a.vel[0] * dt;
        a.pos[1] += a.vel[1] * dt;
        a.pos[2] += a.vel[2] * dt;
      }
    }

    /**
     * Advances (or resets + replays deterministically) to exact timeSec so
     * scrubbing or headless Chrome export produces identical flock frames.
     */
    atTime(timeSec) {
      const targetStep = Math.max(0, Math.floor((timeSec + 1.5) / this.dt));
      if (targetStep < this.simStep) {
        this.reset();
      }
      while (this.simStep < targetStep) {
        this._stepOnce(this.simStep);
        this.simStep++;
      }
      return this.agents.map((a) => ({
        type: "boid",
        pos: a.pos,
        vel: a.vel,
        scale: a.size,
        drum: a.drum,
        castShadow: true,
      }));
    }
  }

  global.RetroBoids = { Flock };
})(window);
