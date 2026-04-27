import * as PIXI from 'pixi.js';

let CELL = 48; // Updated by constructor

export interface VfxEvent {
  type: string;
  skillId?: string;
  pos?: [number, number];
  startPos?: [number, number];
  endPos?: [number, number];
  targetPos?: [number, number];
  centerPos?: [number, number];
  positions?: [number, number][];
  cells?: [number, number][];
  radius?: number;
  duration?: number;
  bot?: string;
  target?: string;
  hitTarget?: boolean;
  fromPos?: [number, number];
  toPos?: [number, number];
  itemType?: string;
}

const POOL_SIZES = {
  particle: 280,
  bolt: 24,
  ring: 30,
  decal: 24,
  wisp: 56,
  arc: 12,
};

interface ActiveEffect {
  type: string;
  life: number;
  maxLife: number;
  update: (deltaSec: number, elapsedSec: number) => void;
  cleanup: () => void;
}

export class AbilityVFXEngine {
  private particlePool: PIXI.Graphics[] = [];
  private boltPool: PIXI.Graphics[] = [];
  private ringPool: PIXI.Graphics[] = [];
  private decalPool: PIXI.Graphics[] = [];
  private wispPool: PIXI.Graphics[] = [];
  private arcPool: PIXI.Graphics[] = [];
  private noiseGraphics = new Map<string, PIXI.Graphics>();

  public effectsContainer: PIXI.Container;
  public decalsContainer: PIXI.Container;
  public overlayContainer: PIXI.Container;
  private screenFlashGfx: PIXI.Graphics;

  private activeHeavyEffects = 0;
  private readonly MAX_HEAVY = 4;

  private activeEffects: ActiveEffect[] = [];
  private decalsQueue: PIXI.Graphics[] = [];

  private frameCount = 0;
  private activeSpiritBombSounds: HTMLAudioElement[] = [];

  private playSfx(path: string, loop = false, volume = 1.0): HTMLAudioElement {
    const audio = new Audio(path);
    audio.loop = loop;
    audio.volume = volume;
    audio.play().catch(e => console.warn('SFX play failed:', path, e));
    this.activeSpiritBombSounds.push(audio);
    return audio;
  }

  private stopSpiritBombSounds() {
    this.activeSpiritBombSounds.forEach(a => {
      a.pause();
      a.currentTime = 0;
    });
    this.activeSpiritBombSounds = [];
  }

  constructor(stage: PIXI.Container, cellSize: number) {
    CELL = cellSize;
    this.decalsContainer = new PIXI.Container();
    this.effectsContainer = new PIXI.Container();
    this.overlayContainer = new PIXI.Container();

    this.screenFlashGfx = new PIXI.Graphics();
    this.screenFlashGfx.visible = false;
    this.overlayContainer.addChild(this.screenFlashGfx);

    stage.addChild(this.decalsContainer);
    stage.addChild(this.effectsContainer);
    stage.addChild(this.overlayContainer);

    this.prewarmPools();
  }

  private prewarmPools() {
    for (let i = 0; i < POOL_SIZES.particle; i++) this.particlePool.push(this.createGfx(this.effectsContainer));
    for (let i = 0; i < POOL_SIZES.bolt; i++) this.boltPool.push(this.createGfx(this.effectsContainer));
    for (let i = 0; i < POOL_SIZES.ring; i++) this.ringPool.push(this.createGfx(this.effectsContainer));
    for (let i = 0; i < POOL_SIZES.decal; i++) this.decalPool.push(this.createGfx(this.decalsContainer));
    for (let i = 0; i < POOL_SIZES.wisp; i++) this.wispPool.push(this.createGfx(this.effectsContainer));
    for (let i = 0; i < POOL_SIZES.arc; i++) this.arcPool.push(this.createGfx(this.effectsContainer));
  }

  private createGfx(parent: PIXI.Container): PIXI.Graphics {
    const g = new PIXI.Graphics();
    g.visible = false;
    parent.addChild(g);
    return g;
  }

  private acquire(pool: PIXI.Graphics[]): PIXI.Graphics | null {
    const g = pool.find(item => !item.visible);
    if (g) {
      g.visible = true;
      g.alpha = 1;
      g.scale.set(1);
      g.x = 0;
      g.y = 0;
      g.rotation = 0;
      g.zIndex = 0;
      g.blendMode = 'normal';
      g.filters = [];
      g.tint = 0xFFFFFF;
      return g;
    }
    return null;
  }

  private free(gfx: PIXI.Graphics) {
    gfx.visible = false;
    gfx.clear();
    gfx.scale.set(1);
    gfx.rotation = 0;
    gfx.alpha = 1;
    gfx.filters = [];
  }

  private addDecal(gfx: PIXI.Graphics) {
    this.decalsQueue.push(gfx);
    if (this.decalsQueue.length > POOL_SIZES.decal) {
      const oldest = this.decalsQueue.shift();
      if (oldest) this.free(oldest);
    }
  }

  public cancelEffect(type: string) {
    for (let i = this.activeEffects.length - 1; i >= 0; i--) {
      const effect = this.activeEffects[i];
      if (effect.type === type) {
        if (effect.cleanup) effect.cleanup();
        this.activeEffects.splice(i, 1);
      }
    }
  }

  public processEvents(events: VfxEvent[], getBotSprite: (botId: string) => PIXI.Sprite | undefined) {
    for (const evt of events) {
      // 1. Fireball
      if (evt.type === 'skill_projectile' && evt.skillId === 'fireball') {
        if (evt.startPos && evt.endPos) this.fireball(evt.startPos, evt.endPos);
      } else if (evt.type === 'skill_explosion' && evt.skillId === 'fireball' && evt.pos) {
        this.fireballExplosion(evt.pos);
      }
      // 2. Ember Toss
      else if (evt.type === 'skill_projectile' && evt.skillId === 'ember_toss') {
        if (evt.startPos && evt.endPos) this.emberToss(evt.startPos, evt.endPos);
      } else if (evt.type === 'skill_explosion' && evt.skillId === 'ember_toss' && evt.pos) {
        this.emberTossExplosion(evt.pos);
      }
      // 3. Inferno Wave
      else if (evt.type === 'skill_cone' && evt.skillId === 'inferno_wave' && evt.bot) {
        const sprite = getBotSprite(evt.bot);
        if (sprite) this.infernoWave(sprite.x, sprite.y, evt.cells || []);
      }
      // 4. Shock Bolt
      else if (evt.type === 'skill_bolt' && evt.skillId === 'shock_bolt') {
        if (evt.startPos && evt.endPos) this.shockBolt(evt.startPos, evt.endPos);
      }
      // 5. Lightning Strike
      else if (evt.type === 'skill_lightning' && evt.targetPos) {
        this.lightningStrike(evt.targetPos);
      }
      // 6. Tempest
      else if (evt.type === 'skill_zone' && evt.skillId === 'tempest' && evt.pos) {
        this.tempestZone(evt.pos, evt.duration || 5);
      } else if (evt.type === 'skill_damage' && evt.skillId === 'tempest' && evt.target) {
        const targetSprite = getBotSprite(evt.target);
        if (targetSprite) this.tempestTriggerStrike(targetSprite);
      }
      // 7. Shadow Strike
      else if (evt.type === 'skill_channel' && evt.skillId === 'shadow_strike' && evt.bot) {
        const sprite = getBotSprite(evt.bot);
        if (sprite) this.shadowStrikeChannel(sprite, evt.duration || 2, evt.radius || 1);
      } else if (evt.type === 'skill_teleport' && evt.skillId === 'shadow_strike' && evt.fromPos && evt.toPos) {
        this.shadowStrikeTeleport(evt.fromPos, evt.toPos, evt.target ? getBotSprite(evt.target) : undefined);
      }
      // 8. Dash
      else if (evt.type === 'skill_dash' && evt.bot) {
        const sprite = getBotSprite(evt.bot);
        if (sprite && evt.startPos && evt.endPos) this.dash(evt.startPos, evt.endPos, sprite);
      }
      // 8.5 Phase Shift
      else if (evt.type === 'skill_buff' && evt.skillId === 'phase_shift' && evt.bot) {
        const sprite = getBotSprite(evt.bot);
        if (sprite) this.phaseShift(sprite, evt.duration || 4);
      }
      // 9. Stone Skin
      else if (evt.type === 'skill_buff' && evt.skillId === 'stone_skin' && evt.bot) {
        const sprite = getBotSprite(evt.bot);
        if (sprite) this.stoneSkin(sprite, evt.duration || 6);
      }
      // 10. Barrier Wall
      else if (evt.type === 'skill_barrier' && evt.bot && evt.positions) {
        const sprite = getBotSprite(evt.bot);
        if (sprite) this.barrierWall(sprite, evt.positions, evt.duration || 5);
      }
      // 11. Rock Slide
      else if (evt.type === 'skill' && (evt.skillId === 'rock_slide' || evt.skillId === 'rockslide') && evt.targetPos) {
        this.rockSlide(evt.targetPos);
      }
      // 12. Earthquake
      else if (evt.type === 'skill' && (evt.skillId === 'earthquake' || evt.skillId === 'earth_quake') && evt.pos) {
        this.earthQuake(evt.pos);
      }
      // 13. Water Pulse
      else if (evt.type === 'skill' && (evt.skillId === 'water_pulse' || evt.skillId === 'waterpulse') && evt.pos) {
        this.waterPulse(evt.pos);
      }
      // 14. Frost Nova
      else if (evt.type === 'skill' && (evt.skillId === 'frost_nova' || evt.skillId === 'frostnova') && evt.pos) {
        this.frostNova(evt.pos);
      }
      // 15. Magic Missile
      else if (evt.type === 'skill' && (evt.skillId === 'magic_missile' || evt.skillId === 'magicmissile') && evt.startPos && evt.targetPos) {
        this.magicMissile(evt.startPos, evt.targetPos);
      }
      // 16. Arcane Blast
      else if (evt.type === 'skill' && (evt.skillId === 'arcane_blast' || evt.skillId === 'arcaneblast') && evt.pos) {
        this.arcaneBlast(evt.pos);
      }
      // 17. Meditation
      else if (evt.type === 'skill_buff' && evt.skillId === 'meditation' && evt.bot) {
        const sprite = getBotSprite(evt.bot);
        if (sprite) this.meditation(sprite, evt.duration || 3);
      }
      // 18. Life Sap
      else if (evt.type === 'skill_damage' && evt.skillId === 'life_sap' && evt.bot && evt.target) {
        const s = getBotSprite(evt.bot);
        const t = getBotSprite(evt.target);
        if (s && t) this.lifeSapBeam(s, t);
      }
      // 19. Spirit Bomb
      else if (evt.type === 'spirit_bomb_charge' && evt.centerPos) {
        this.spiritBombCharge(evt.centerPos);
      } else if (evt.type === 'spirit_bomb_throw' && evt.startPos && evt.targetPos) {
        this.cancelEffect('spirit_bomb_charge');
        this.spiritBombThrow(evt.startPos, evt.targetPos);
      } else if (evt.type === 'spirit_bomb_explode' && evt.centerPos) {
        this.cancelEffect('spirit_bomb_throw');
        this.spiritBombExplode(evt.centerPos);
      }
    }
  }

  public syncNoise(beacons: { x: number; y: number; strength: number; turnsLeft: number }[]) {
    const activeKeys = new Set<string>();
    const pulseTime = this.frameCount / 12;

    for (const beacon of beacons) {
      const key = `${beacon.x},${beacon.y}`;
      activeKeys.add(key);

      let gfx: PIXI.Graphics | null = this.noiseGraphics.get(key) ?? null;
      if (!gfx) {
        const acquired = this.acquire(this.ringPool);
        if (!acquired) continue;
        gfx = acquired;
        this.noiseGraphics.set(key, gfx);
      }

      const p = this.t2p(beacon.x, beacon.y);
      const strength = Math.max(1, beacon.strength);
      const life = Math.max(1, beacon.turnsLeft);
      const fade = Math.min(1, life / 8);
      const pulse = 0.88 + 0.12 * Math.sin(pulseTime * 3 + strength);
      const outer = CELL * (0.82 + Math.min(1.25, strength * 0.075)) * pulse;
      const inner = outer * 0.62;
      const core = outer * 0.14;

      gfx.blendMode = 'add';

      gfx.clear();
      // High-visibility filled halo so noise remains readable even in busy fights.
      gfx.circle(p.x, p.y, outer * 1.01).fill({ color: 0x082f49, alpha: 0.06 * fade });
      gfx.circle(p.x, p.y, inner).fill({ color: 0x0ea5e9, alpha: 0.045 * fade });
      gfx.circle(p.x, p.y, core).fill({ color: 0xe0f2fe, alpha: 0.1 * fade });

      gfx.circle(p.x, p.y, outer).stroke({ color: 0x67e8f9, width: 2.0, alpha: 0.36 * fade });
      gfx.circle(p.x, p.y, inner).stroke({ color: 0xffffff, width: 1.1, alpha: 0.28 * fade });

      const rays = 5;
      for (let i = 0; i < rays; i++) {
        const angle = (i / rays) * Math.PI * 2 + pulseTime * 0.2;
        const startR = outer * 0.35;
        const endR = outer + 7 + Math.sin(pulseTime * 2 + i) * 1.8;
        gfx.moveTo(p.x + Math.cos(angle) * startR, p.y + Math.sin(angle) * startR);
        gfx.lineTo(p.x + Math.cos(angle) * endR, p.y + Math.sin(angle) * endR);
      }
      gfx.stroke({ color: 0x7dd3fc, width: 1.1, alpha: 0.24 * fade });

      // Rotating arc accents make active noise easy to spot at a glance.
      const arcR = outer * 1.04;
      const spinA = pulseTime * 0.26;
      gfx.arc(p.x, p.y, arcR, spinA, spinA + Math.PI * 0.6);
      gfx.stroke({ color: 0xffffff, width: 1.3, alpha: 0.2 * fade });
      gfx.arc(p.x, p.y, arcR * 0.9, spinA + Math.PI, spinA + Math.PI + Math.PI * 0.45);
      gfx.stroke({ color: 0xa5f3fc, width: 1.0, alpha: 0.18 * fade });
    }

    for (const [key, gfx] of this.noiseGraphics.entries()) {
      if (activeKeys.has(key)) continue;
      this.noiseGraphics.delete(key);
      this.free(gfx);
    }
  }

  public update(dt: number) {
    this.frameCount++;

    // Ticker loop for active effects
    for (let i = this.activeEffects.length - 1; i >= 0; i--) {
      const effect = this.activeEffects[i];
      effect.life -= dt;
      effect.update(dt, effect.maxLife - effect.life);

      if (effect.life <= 0) {
        effect.cleanup();
        this.activeEffects.splice(i, 1);
      }
    }

    // Decay flash
    if (this.screenFlashGfx.visible) {
      this.screenFlashGfx.alpha *= 0.85;
      if (this.screenFlashGfx.alpha < 0.05) this.screenFlashGfx.visible = false;
    }
  }

  private addEffect(effect: ActiveEffect) {
    this.activeEffects.push(effect);
  }

  private t2p(tx: number, ty: number) {
    return { x: tx * CELL + CELL / 2, y: ty * CELL + CELL / 2 };
  }

  // --- 1. Fireball ---
  private fireball(startPos: [number, number], endPos: [number, number]) {
    const s = this.t2p(startPos[0], startPos[1]);
    const d = this.t2p(endPos[0], endPos[1]);

    const gfx = this.acquire(this.boltPool);
    if (!gfx) return;
    gfx.blendMode = 'add';
    const sizeScale = 2;
    const dist = Math.hypot(d.x - s.x, d.y - s.y);
    const life = Math.min(1.35, Math.max(0.6, dist / 280));
    const angle = Math.atan2(d.y - s.y, d.x - s.x);

    this.addEffect({
      type: 'fireball', life, maxLife: life,
      update: (dt, el) => {
        const t = el / life;
        const cx = s.x + (d.x - s.x) * t;
        const cy = s.y + (d.y - s.y) * t;
        const dirX = Math.cos(angle);
        const dirY = Math.sin(angle);
        const sideX = -dirY;
        const sideY = dirX;
        const flicker = 0.86 + 0.14 * Math.sin(el * 40);
        const headR = (11 + 1.4 * Math.sin(el * 28)) * sizeScale;

        gfx.clear();

        for (let w = 0; w < 2; w++) {
          const baseDist = (16 + w * 11) * sizeScale;
          const wx = cx - dirX * baseDist + sideX * Math.sin(el * (8 + w * 2)) * (3 + w * 1.4) * sizeScale;
          const wy = cy - dirY * baseDist + sideY * Math.cos(el * (7 + w * 2)) * (2 + w * 1.2) * sizeScale;
          const tipLen = (8 - w * 2) * sizeScale;
          const tailLen = (11 + w * 5) * sizeScale;
          const wide = (8 - w * 2.2) * sizeScale;

          gfx.moveTo(wx + dirX * tipLen, wy + dirY * tipLen)
            .lineTo(wx + sideX * wide, wy + sideY * wide)
            .lineTo(wx - dirX * tailLen + sideX * (wide * 0.45), wy - dirY * tailLen + sideY * (wide * 0.45))
            .lineTo(wx - dirX * (tailLen + 2), wy - dirY * (tailLen + 2))
            .lineTo(wx - dirX * tailLen - sideX * (wide * 0.45), wy - dirY * tailLen - sideY * (wide * 0.45))
            .lineTo(wx - sideX * wide, wy - sideY * wide)
            .fill({ color: w === 0 ? 0xCC3300 : 0x992200, alpha: (w === 0 ? 0.30 : 0.20) * flicker });
        }

        for (let i = -1; i <= 1; i++) {
          const off = i * 5.5 * sizeScale;
          const wave = Math.sin(el * 22 + i * 1.9);
          const tipLen = (18 + wave * 6) * sizeScale;
          const baseX = cx - dirX * 5 * sizeScale + sideX * off;
          const baseY = cy - dirY * 5 * sizeScale + sideY * off;
          const tipX = cx + dirX * 4 * sizeScale + sideX * off * 0.4;
          const tipY = cy + dirY * tipLen + sideY * wave * 1.5 * sizeScale;

          gfx.moveTo(baseX - sideX * 3.2 * sizeScale, baseY - sideY * 3.2 * sizeScale)
            .lineTo(baseX + sideX * 3.2 * sizeScale, baseY + sideY * 3.2 * sizeScale)
            .lineTo(tipX, tipY)
            .fill({ color: i === 0 ? 0xFFAA00 : 0xFF6600, alpha: 0.44 * flicker });
        }

        const drawRotatedOval = (ox: number, oy: number, rx: number, ry: number, color: number, alpha: number, jitter = 0) => {
          const steps = 24;
          for (let i = 0; i <= steps; i++) {
            const a = (i / steps) * Math.PI * 2;
            const edge = 1 + jitter * Math.sin(a * 3 + el * 18 + i * 0.13);
            const ux = Math.cos(a) * rx * edge;
            const uy = Math.sin(a) * ry * edge;
            const px = ox + ux * dirX + uy * sideX;
            const py = oy + ux * dirY + uy * sideY;
            if (i === 0) gfx.moveTo(px, py);
            else gfx.lineTo(px, py);
          }
          gfx.fill({ color, alpha });
        };

        const pulse = 1 + 0.11 * Math.sin(el * 18) + 0.05 * Math.sin(el * 36);
        const baseRx = headR * 1.45 * pulse;
        const baseRy = headR * 0.9 * pulse;
        drawRotatedOval(cx, cy, baseRx + 3 * sizeScale, baseRy + 2 * sizeScale, 0xFF4A00, 0.90 * flicker, 0.07);
        drawRotatedOval(cx + dirX * 2 * sizeScale, cy + dirY * 2 * sizeScale, baseRx * 0.72, baseRy * 0.7, 0xFFB000, 0.95, 0.09);
        drawRotatedOval(cx + dirX * 4 * sizeScale, cy + dirY * 3 * sizeScale, baseRx * 0.28, baseRy * 0.34, 0xFFF5D0, 0.95, 0.04);

        if (this.frameCount % 2 === 0) {
          const p = this.acquire(this.particlePool);
          if (p) {
            const pa = angle + Math.PI + (Math.random() - 0.5) * 0.5;
            const speed = 80 + Math.random() * 90;
            const pLife = 0.22 + Math.random() * 0.12;
            let px = cx - dirX * 8 * sizeScale;
            let py = cy - dirY * 8 * sizeScale;
            this.addEffect({
              type: 'fb_p', life: pLife, maxLife: pLife,
              update: (pdt, pel) => {
                px += Math.cos(pa) * speed * pdt;
                py += Math.sin(pa) * speed * pdt;
                const pt = pel / pLife;
                p.clear().circle(px, py, 4.5 * sizeScale * (1 - pt)).fill({ color: 0xFF6600, alpha: 0.95 * (1 - pt) });
              },
              cleanup: () => this.free(p)
            });
          }
        }
      },
      cleanup: () => this.free(gfx)
    });
  }

  private fireballExplosion(pos: [number, number]) {
    const p = this.t2p(pos[0], pos[1]);
    const ring = this.acquire(this.ringPool);
    if (ring) {
      this.addEffect({
        type: 'fb_exp', life: 0.3, maxLife: 0.3,
        update: (dt, el) => ring.clear().circle(p.x, p.y, (el / 0.3) * 60).stroke({ color: 0xFF6600, width: 4, alpha: 1 - el / 0.3 }),
        cleanup: () => this.free(ring)
      });
    }
  }

  // --- 2. Ember Toss ---
  private emberToss(startPos: [number, number], endPos: [number, number]) {
    const s = this.t2p(startPos[0], startPos[1]);
    const d = this.t2p(endPos[0], endPos[1]);
    const ember = this.acquire(this.boltPool);
    if (!ember) return;
    ember.blendMode = 'add';
    const life = 0.6;
    const arcHeight = CELL * 2.5;

    this.addEffect({
      type: 'ember', life, maxLife: life,
      update: (dt, el) => {
        const t = el / life;
        const curX = s.x + (d.x - s.x) * t;
        const curY = s.y + (d.y - s.y) * t - Math.sin(t * Math.PI) * arcHeight;
        ember.clear().circle(curX, curY, 36).fill({ color: 0xFF4400, alpha: 0.3 })
          .circle(curX, curY, 21).fill({ color: 0xFFAA00 })
          .circle(curX, curY, 9).fill({ color: 0xFFFFFF });
        if (this.frameCount % 2 === 0) {
          const p = this.acquire(this.particlePool);
          if (p) {
            const isSpark = Math.random() > 0.4;
            const pLife = 0.4 + Math.random() * 0.3;
            this.addEffect({
              type: 'ember_trail', life: pLife, maxLife: pLife,
              update: (pdt, pel) => {
                p.clear().circle(curX + (Math.random() - 0.5) * 4, curY + (Math.random() - 0.5) * 4, (isSpark ? 3 : 5) * (1 - pel / pLife))
                  .fill({ color: isSpark ? 0xFF9900 : 0x222222, alpha: 0.8 * (1 - pel / pLife) });
              },
              cleanup: () => this.free(p)
            });
          }
        }
      },
      cleanup: () => this.free(ember)
    });
  }

  private emberTossExplosion(pos: [number, number]) {
    const p = this.t2p(pos[0], pos[1]);
    const flash = this.acquire(this.ringPool);
    if (flash) {
      this.addEffect({
        type: 'e_land', life: 0.25, maxLife: 0.25,
        update: (dt, el) => flash.clear().circle(p.x, p.y, (el / 0.25) * CELL * 1.5).fill({ color: 0xFFAA00, alpha: 0.6 * (1 - el / 0.25) }),
        cleanup: () => this.free(flash)
      });
    }

    for (let i = 0; i < 15; i++) {
      const g = this.acquire(this.particlePool);
      if (g) {
        const a = Math.random() * Math.PI * 2;
        const s = 60 + Math.random() * 100;
        let px = p.x;
        let py = p.y;
        this.addEffect({
          type: 'e_burst', life: 0.5, maxLife: 0.5,
          update: (dt, el) => {
            px += Math.cos(a) * s * dt;
            py += Math.sin(a) * s * dt;
            g.clear().circle(px, py, 4 * (1 - el / 0.5)).fill({ color: 0xFF8800, alpha: 1 - el / 0.5 });
          },
          cleanup: () => this.free(g)
        });
      }
    }
    this.scorchDecal(p.x, p.y, 16);
  }

  // --- 3. Inferno Wave ---
  private infernoWave(bx: number, by: number, affectedCells: [number, number][]) {
    const layers = [
      this.acquire(this.arcPool),
      this.acquire(this.arcPool),
      this.acquire(this.arcPool),
      this.acquire(this.arcPool),
      this.acquire(this.arcPool),
    ];
    const groundHeat = this.acquire(this.decalPool);

    if (layers.some(l => !l)) {
      layers.forEach(l => { if (l) this.free(l); });
      if (groundHeat) this.free(groundHeat);
      return;
    }

    layers.forEach(l => {
      if (l) l.blendMode = 'add';
    });
    if (groundHeat) {
      groundHeat.blendMode = 'normal';
      groundHeat.zIndex = -1;
    }

    const maxDist = CELL * 6.9;
    let angle = 0;
    if (affectedCells.length > 0) {
      const cx = affectedCells.reduce((s, c) => s + c[0], 0) / affectedCells.length * CELL + CELL / 2;
      const cy = affectedCells.reduce((s, c) => s + c[1], 0) / affectedCells.length * CELL + CELL / 2;
      angle = Math.atan2(cy - by, cx - bx);
    }

    const tongueSeeds = Array.from({ length: 42 }, (_, i) => {
      const p = (i + 0.5) / 42;
      return {
        p,
        lenMul: 0.72 + Math.random() * 0.85,
        widthMul: 0.6 + Math.random() * 0.9,
        phase: Math.random() * Math.PI * 2,
        speed: 8 + Math.random() * 15,
        sway: 0.6 + Math.random() * 0.95,
        hotspot: Math.random(),
        baseNorm: Math.pow(Math.random(), 1.8),
      };
    });

    let finalReach = CELL * 0.8;
    let finalSpread = Math.PI / 12;

    const drawHeatFootprint = (
      g: PIXI.Graphics,
      reach: number,
      spread: number,
      alphaOuter: number,
      alphaCore: number,
      time: number,
    ) => {
      const seg = 30;
      const a0 = angle - spread;
      const a1 = angle + spread;

      g.moveTo(0, 0);
      for (let i = 0; i <= seg; i++) {
        const p = i / seg;
        const a = a0 + (a1 - a0) * p;
        const rNoise = 1 + 0.06 * Math.sin(time * 5 + p * 12.5);
        const rr = reach * (0.92 + 0.08 * Math.sin(p * Math.PI)) * rNoise;
        g.lineTo(Math.cos(a) * rr, Math.sin(a) * rr);
      }
      for (let i = seg; i >= 0; i--) {
        const p = i / seg;
        const a = a0 + (a1 - a0) * p;
        const rr = Math.max(CELL * 0.24, reach * 0.2 * (0.88 + 0.14 * Math.sin(time * 3.6 + p * 8.1)));
        g.lineTo(Math.cos(a) * rr, Math.sin(a) * rr);
      }
      g.fill({ color: 0xFF8A2A, alpha: alphaOuter });

      g.moveTo(0, 0);
      for (let i = 0; i <= seg; i++) {
        const p = i / seg;
        const a = a0 + (a1 - a0) * p;
        const rr = reach * (0.56 + 0.04 * Math.sin(time * 6.2 + p * 10.4));
        g.lineTo(Math.cos(a) * rr, Math.sin(a) * rr);
      }
      for (let i = seg; i >= 0; i--) {
        const p = i / seg;
        const a = a0 + (a1 - a0) * p;
        const rr = Math.max(CELL * 0.16, reach * 0.11 * (0.92 + 0.12 * Math.sin(time * 4.4 + p * 7.6)));
        g.lineTo(Math.cos(a) * rr, Math.sin(a) * rr);
      }
      g.fill({ color: 0xFFD46A, alpha: alphaCore });
    };

    this.addEffect({
      type: 'inferno', life: 1.2, maxLife: 1.2,
      update: (dt, el) => {
        const t = el / 1.2;
        const reach = maxDist * Math.pow(t, 0.92);
        const spreadBase = (Math.PI / 9.4) + (Math.PI / 4.7) * t;
        const spreadPulse = 1 + 0.03 * Math.sin(el * 5.3);
        const spread = spreadBase * spreadPulse;
        const flicker = 0.8 + 0.2 * Math.sin(el * 23.5) + 0.08 * Math.sin(el * 48.0);

        finalReach = reach;
        finalSpread = spread;

        const drawRaggedBand = (
          g: PIXI.Graphics,
          innerScale: number,
          outerScale: number,
          color: number,
          alpha: number,
          roughness: number,
          phase: number,
        ) => {
          const seg = 34;
          const a0 = angle - spread;
          const a1 = angle + spread;

          g.moveTo(0, 0);
          for (let i = 0; i <= seg; i++) {
            const p = i / seg;
            const baseA = a0 + (a1 - a0) * p;
            const a = baseA + 0.015 * Math.sin(el * 3.8 + phase + p * 9.5);
            const lobe = Math.sin(p * Math.PI);
            const wave = 1 + roughness * (
              0.5 * Math.sin(el * 11 + phase + p * 16) +
              0.3 * Math.sin(el * 21 + phase * 1.4 + p * 29) +
              0.2 * Math.sin(el * 35 + p * 45)
            );
            const rr = reach * outerScale * (0.82 + 0.23 * lobe) * wave;
            g.lineTo(Math.cos(a) * rr, Math.sin(a) * rr);
          }

          for (let i = seg; i >= 0; i--) {
            const p = i / seg;
            const a = a0 + (a1 - a0) * p;
            const lobe = Math.sin(p * Math.PI);
            const wave = 1 + roughness * 0.18 * Math.sin(el * 8.5 + phase + p * 8.8);
            // Keep the inner body anchored near the caster so the wave does not look detached.
            const sourceCore = CELL * (0.24 + 0.07 * lobe) * (0.94 + 0.06 * Math.sin(el * 7.8 + phase + p * 5.2));
            const rr = sourceCore + reach * innerScale * 0.14 * (0.9 + 0.1 * lobe) * wave;
            g.lineTo(Math.cos(a) * rr, Math.sin(a) * rr);
          }

          g.fill({ color, alpha });
        };

        const drawSmoothFront = (
          g: PIXI.Graphics,
          frontReach: number,
          frontSpread: number,
          alphaMul: number,
        ) => {
          const seg = 44;
          const a0 = angle - frontSpread;
          const a1 = angle + frontSpread;
          const frontDepth = CELL * (0.62 + 0.08 * Math.sin(el * 6.3));

          g.moveTo(0, 0);
          for (let i = 0; i <= seg; i++) {
            const p = i / seg;
            const a = a0 + (a1 - a0) * p;
            const lobe = Math.sin(p * Math.PI);
            const wave = 1 + 0.02 * Math.sin(el * 10.5 + p * 8.2) + 0.01 * Math.sin(el * 17.5 + p * 14.0);
            const rr = frontReach * (0.95 + 0.06 * lobe) * wave;
            g.lineTo(Math.cos(a) * rr, Math.sin(a) * rr);
          }
          for (let i = seg; i >= 0; i--) {
            const p = i / seg;
            const a = a0 + (a1 - a0) * p;
            const lobe = Math.sin(p * Math.PI);
            const rr = Math.max(CELL * 0.32, frontReach - frontDepth * (0.84 + 0.16 * lobe));
            g.lineTo(Math.cos(a) * rr, Math.sin(a) * rr);
          }
          g.fill({ color: 0xFF6A1A, alpha: 0.33 * flicker * alphaMul });

          g.moveTo(0, 0);
          for (let i = 0; i <= seg; i++) {
            const p = i / seg;
            const a = a0 + (a1 - a0) * p;
            const lobe = Math.sin(p * Math.PI);
            const rr = frontReach * (0.89 + 0.045 * lobe + 0.008 * Math.sin(el * 13.5 + p * 9.6));
            g.lineTo(Math.cos(a) * rr, Math.sin(a) * rr);
          }
          for (let i = seg; i >= 0; i--) {
            const p = i / seg;
            const a = a0 + (a1 - a0) * p;
            const lobe = Math.sin(p * Math.PI);
            const rr = Math.max(CELL * 0.30, frontReach - frontDepth * (0.58 + 0.12 * lobe));
            g.lineTo(Math.cos(a) * rr, Math.sin(a) * rr);
          }
          g.fill({ color: 0xFFCC66, alpha: 0.26 * flicker * alphaMul });
        };

        if (groundHeat) {
          groundHeat.clear();
          groundHeat.x = bx;
          groundHeat.y = by;
          drawHeatFootprint(groundHeat, reach, spread, 0.24 * (1 - t * 0.28), 0.14 * (1 - t * 0.35), el);
        }

        const back = layers[0]!;
        const mid = layers[1]!;
        const core = layers[2]!;
        const tongues = layers[3]!;
        const highlights = layers[4]!;

        [back, mid, core, tongues, highlights].forEach(l => {
          l.clear();
          l.x = bx;
          l.y = by;
        });

        // Patchy base masses to avoid smooth arc/sector look.
        drawRaggedBand(back, 0.12, 1.00, 0xAA0000, 0.34 * flicker, 0.22, 0.8);
        drawRaggedBand(mid, 0.14, 0.88, 0xFF4400, 0.42 * flicker, 0.24, 1.7);
        drawRaggedBand(core, 0.16, 0.70, 0xFF6600, 0.45 * flicker, 0.2, 2.4);

        // Smooth, spread fire sheet at the leading edge.
        drawSmoothFront(highlights, reach, spread, 1);

        const tipPoints: Array<{ x: number; y: number; a: number }> = [];

        for (const seed of tongueSeeds) {
          const sidePos = seed.p;
          const baseA = angle - spread + sidePos * spread * 2;
          const flowNorm = (seed.baseNorm + el * (0.22 + seed.speed * 0.02)) % 1;
          const frontBlend = Math.max(0, Math.min(1, (flowNorm - 0.72) / 0.28));
          const swayMag = 0.04 * (1 - frontBlend) + 0.012 * frontBlend;
          const sway = Math.sin(el * seed.sway + seed.phase) * swayMag;
          const a = baseA + sway;

          const density = 1 - Math.pow(seed.p - 0.5, 2) * 4;
          const baseNorm = flowNorm;
          const baseR = reach * (0.06 + baseNorm * 0.86);

          const flick = 0.76 + (0.5 - 0.22 * frontBlend) * Math.sin(el * seed.speed + seed.phase);
          const len = CELL * (0.38 + 0.78 * seed.lenMul) * (0.95 - baseNorm * 0.4) * (0.82 + 0.18 * density) * (0.92 + 0.08 * flick) * (1 - 0.22 * frontBlend);
          const width = CELL * (0.07 + 0.11 * seed.widthMul) * (1 - baseNorm * 0.35) * (1 - 0.18 * frontBlend);

          const tx = Math.cos(a);
          const ty = Math.sin(a);
          const nx = -ty;
          const ny = tx;

          const bx0 = tx * baseR;
          const by0 = ty * baseR;
          const tipX = tx * (baseR + len);
          const tipY = ty * (baseR + len);

          const zoneHot = baseNorm < 0.24 || seed.hotspot > 0.8;
          const zoneMid = baseNorm < 0.7;

          const bodyColor = zoneHot ? (seed.hotspot > 0.5 ? 0xFFDD00 : 0xFFFFAA) : zoneMid ? (seed.hotspot > 0.55 ? 0xFF6600 : 0xFF4400) : 0xFF1100;
          const bodyAlpha = (zoneHot ? 0.4 : zoneMid ? 0.35 : 0.29) * (0.82 + 0.18 * density) * (0.92 - baseNorm * 0.3);

          tongues.moveTo(bx0 + nx * width, by0 + ny * width)
            .lineTo(bx0 - nx * width, by0 - ny * width)
            .lineTo(tipX, tipY)
            .fill({ color: bodyColor, alpha: bodyAlpha * flicker });

          if (zoneHot) {
            const innerBase = baseR * 0.9;
            const hotLen = len * (0.5 + 0.25 * Math.sin(el * 19 + seed.phase));
            const hotWidth = width * 0.58;
            const hbX = tx * innerBase;
            const hbY = ty * innerBase;
            const htX = tx * (innerBase + hotLen);
            const htY = ty * (innerBase + hotLen);

            highlights.moveTo(hbX + nx * hotWidth, hbY + ny * hotWidth)
              .lineTo(hbX - nx * hotWidth, hbY - ny * hotWidth)
              .lineTo(htX, htY)
              .fill({ color: 0xFFFFAA, alpha: 0.34 * flicker });

            highlights.circle(hbX + tx * (CELL * 0.1), hbY + ty * (CELL * 0.1), CELL * (0.045 + 0.03 * Math.sin(el * 16 + seed.phase)))
              .fill({ color: 0xFFDD00, alpha: 0.26 * flicker });
          }

          const tipFade = CELL * 0.14 * (1 - 0.75 * frontBlend);
          if (tipFade > CELL * 0.04) {
            highlights.moveTo(tipX + nx * tipFade * 0.35, tipY + ny * tipFade * 0.35)
              .lineTo(tipX - nx * tipFade * 0.35, tipY - ny * tipFade * 0.35)
              .lineTo(tipX + tx * tipFade * 1.05, tipY + ty * tipFade * 1.05)
              .fill({ color: 0xAA0000, alpha: (0.16 + 0.06 * (1 - frontBlend)) * flicker });
          }

          tipPoints.push({ x: bx + tipX, y: by + tipY, a });
        }

        // Continuous breakaway embers from flame tips.
        if (this.frameCount % 2 === 0 && tipPoints.length > 0) {
          for (let e = 0; e < 2; e++) {
            const source = tipPoints[Math.floor(Math.random() * tipPoints.length)];
            const p = this.acquire(this.particlePool);
            if (!p) break;

            const pa = source.a + (Math.random() - 0.5) * 0.34;
            const speed = 75 + Math.random() * 65;
            const lifeP = 0.38 + Math.random() * 0.12;
            let px = source.x;
            let py = source.y;
            const drift = (Math.random() - 0.5) * 16;

            this.addEffect({
              type: 'iw_p', life: lifeP, maxLife: lifeP,
              update: (pdt, pel) => {
                px += (Math.cos(pa) * speed + Math.cos(pa + Math.PI / 2) * drift) * pdt;
                py += (Math.sin(pa) * speed + Math.sin(pa + Math.PI / 2) * drift) * pdt;
                py -= 14 * pdt;
                const pt = pel / lifeP;
                p.clear().circle(px, py, (2.8 + Math.sin(pel * 25) * 0.55) * (1 - pt)).fill({ color: 0xFFAA00, alpha: 0.94 * (1 - pt) });
              },
              cleanup: () => this.free(p),
            });
          }
        }
      },
      cleanup: () => {
        layers.forEach(l => { if (l) this.free(l); });

        if (groundHeat) {
          this.addEffect({
            type: 'inferno_heat_linger',
            life: 1.25,
            maxLife: 1.25,
            update: (ldt, lel) => {
              const lt = lel / 1.25;
              groundHeat.clear();
              groundHeat.x = bx;
              groundHeat.y = by;
              drawHeatFootprint(
                groundHeat,
                finalReach,
                finalSpread,
                0.24 * (1 - lt),
                0.16 * (1 - lt),
                lel,
              );
            },
            cleanup: () => this.free(groundHeat),
          });
        }
      }
    });
  }

  // --- 4. Shock Bolt ---
  private shockBolt(startPos: [number, number], endPos: [number, number]) {
    const s = this.t2p(startPos[0], startPos[1]);
    const d = this.t2p(endPos[0], endPos[1]);
    const bolt = this.acquire(this.boltPool);
    if (!bolt) return;
    bolt.blendMode = 'add';
    const life = 0.15;
    this.addEffect({
      type: 'shock', life, maxLife: life,
      update: (dt, el) => {
        bolt.clear();
        this.drawChaoticLightningStrike(bolt, s, d, el, life, 3, 0.85);
      },
      cleanup: () => { this.free(bolt); }
    });
  }

  // --- 5. Lightning Strike ---
  private lightningStrike(targetPos: [number, number]) {
    const d = this.t2p(targetPos[0], targetPos[1]);
    const bolt = this.acquire(this.boltPool);
    if (!bolt) return;
    bolt.blendMode = 'add';
    this.addEffect({
      type: 'ls', life: 0.15, maxLife: 0.15,
      update: (dt, el) => {
        bolt.clear();
        const top = { x: d.x + (Math.random() - 0.5) * CELL * 0.9, y: -CELL * 0.6 };
        this.drawChaoticLightningStrike(bolt, top, d, el, 0.15, 4, 1);
      },
      cleanup: () => { this.free(bolt); this.scorchDecal(d.x, d.y, 16); }
    });
  }

  // --- 6. Tempest ---
  private tempestZone(pos: [number, number], duration: number) {
    const p = this.t2p(pos[0], pos[1]);
    const border = this.acquire(this.ringPool);
    const field = this.acquire(this.arcPool);
    const forks = this.acquire(this.boltPool);
    if (!border || !field || !forks) {
      if (border) this.free(border);
      if (field) this.free(field);
      if (forks) this.free(forks);
      return;
    }
    border.blendMode = 'add';
    field.blendMode = 'add';
    forks.blendMode = 'add';

    const cloudSeeds = Array.from({ length: 14 }, (_, i) => ({
      r: 0.18 + Math.random() * 0.75,
      a: (i / 14) * Math.PI * 2,
      drift: 0.5 + Math.random() * 0.9,
      phase: Math.random() * Math.PI * 2,
      size: CELL * (0.25 + Math.random() * 0.35),
      lift: (Math.random() - 0.5) * CELL * 0.9,
    }));

    this.addEffect({
      type: 'tempest', life: duration, maxLife: duration,
      update: (dt, el) => {
        const spread = CELL * 4;
        const pulse = 0.78 + 0.22 * Math.sin(el * 7.8);

        border.clear();
        field.clear();
        forks.clear();

        // Outer rotating electric rings.
        for (let i = 0; i < 18; i++) {
          const a = (i / 18) * Math.PI * 2 + el * 1.25;
          const sweep = 0.14 + 0.08 * Math.sin(el * 4 + i);
          border.arc(p.x, p.y, spread, a, a + sweep)
            .stroke({ color: 0x6FD8FF, width: 2.8, alpha: 0.42 * pulse });
        }
        for (let i = 0; i < 12; i++) {
          const a = (i / 12) * Math.PI * 2 - el * 0.95;
          const sweep = 0.2 + 0.07 * Math.sin(el * 5.2 + i * 1.3);
          border.arc(p.x, p.y, spread * 0.78, a, a + sweep)
            .stroke({ color: 0x2E77FF, width: 2.1, alpha: 0.38 * pulse });
        }

        // Storm cloud and charged plasma body inside the zone.
        field.circle(p.x, p.y, spread * (0.97 + 0.02 * Math.sin(el * 3.2))).fill({ color: 0x0A1C44, alpha: 0.16 * pulse });
        field.circle(p.x, p.y, spread * 0.74).fill({ color: 0x15377A, alpha: 0.12 * pulse });

        for (const s of cloudSeeds) {
          const a = s.a + el * s.drift + Math.sin(el * 1.7 + s.phase) * 0.22;
          const rr = spread * s.r;
          const cx = p.x + Math.cos(a) * rr;
          const cy = p.y + Math.sin(a) * rr * 0.76 + s.lift + Math.sin(el * 2.2 + s.phase) * 3;
          const sz = s.size * (0.84 + 0.22 * Math.sin(el * 2.6 + s.phase));
          field.circle(cx, cy, sz).fill({ color: 0x2A5EC9, alpha: 0.16 * pulse });
          field.circle(cx + 2, cy - 1, sz * 0.58).fill({ color: 0x8ADFFF, alpha: 0.11 * pulse });
        }

        // Chaotic lightning forks continuously striking within the tempest area.
        const forkCount = 2 + (Math.sin(el * 13) > 0 ? 1 : 0);
        for (let i = 0; i < forkCount; i++) {
          const a = (i / forkCount) * Math.PI * 2 + el * 2.1 + i * 0.9;
          const rr = spread * (0.28 + 0.55 * Math.abs(Math.sin(el * 2.6 + i)));
          const tx = p.x + Math.cos(a) * rr;
          const ty = p.y + Math.sin(a) * rr * 0.82;
          const top = { x: tx + (Math.random() - 0.5) * CELL * 0.6, y: p.y - spread * 1.35 };
          this.drawChaoticLightningStrike(forks, top, { x: tx, y: ty }, (el * 2 + i * 0.06) % 0.2, 0.2, 2, 0.55);
        }

        // Charged sparks whipping around the zone.
        if (this.frameCount % 3 === 0) {
          const spark = this.acquire(this.particlePool);
          if (spark) {
            const a = Math.random() * Math.PI * 2;
            const rr = spread * (0.2 + Math.random() * 0.8);
            let sx = p.x + Math.cos(a) * rr;
            let sy = p.y + Math.sin(a) * rr;
            const lifeS = 0.28;
            const vx = Math.cos(a + Math.PI / 2) * (24 + Math.random() * 28);
            const vy = Math.sin(a + Math.PI / 2) * (24 + Math.random() * 28);
            this.addEffect({
              type: 'tempest_spark', life: lifeS, maxLife: lifeS,
              update: (sdt, sel) => {
                sx += vx * sdt;
                sy += vy * sdt;
                const st = sel / lifeS;
                spark.clear().circle(sx, sy, 2.8 * (1 - st)).fill({ color: 0xBFEFFF, alpha: 0.9 * (1 - st) });
              },
              cleanup: () => this.free(spark)
            });
          }
        }
      },
      cleanup: () => {
        this.free(border);
        this.free(field);
        this.free(forks);
      }
    });
  }

  private tempestTriggerStrike(target: PIXI.Sprite) {
    const tx = target.x, ty = target.y, bolt = this.acquire(this.boltPool);
    if (!bolt) return;
    bolt.blendMode = 'add';
    this.addEffect({
      type: 't_strike', life: 0.2, maxLife: 0.2,
      update: (dt, el) => {
        bolt.clear();
        const top = { x: tx + (Math.random() - 0.5) * CELL * 0.9, y: -CELL * 0.6 };
        this.drawChaoticLightningStrike(bolt, top, { x: tx, y: ty }, el, 0.2, 4, 1);
      },
      cleanup: () => this.free(bolt)
    });
  }

  // --- 7. Shadow Strike ---
  private shadowStrikeChannel(bot: PIXI.Sprite, duration: number, radiusTiles: number) {
    const outer = this.acquire(this.ringPool);
    const inner = this.acquire(this.ringPool);
    const swirl = this.acquire(this.arcPool);
    const fogLayers = Array.from({ length: 4 }, () => this.acquire(this.wispPool)).filter(Boolean) as PIXI.Graphics[];
    if (!outer || !inner || !swirl || fogLayers.length < 3) {
      if (outer) this.free(outer);
      if (inner) this.free(inner);
      if (swirl) this.free(swirl);
      fogLayers.forEach(f => this.free(f));
      return;
    }
    outer.blendMode = 'normal';
    inner.blendMode = 'normal';
    swirl.blendMode = 'add';
    fogLayers.forEach(f => { f.blendMode = 'normal'; });

    const fogSeedLayers = fogLayers.map((_, layerIdx) => {
      const blobs = 10 + layerIdx * 2;
      return Array.from({ length: blobs }, () => ({
        baseAngle: Math.random() * Math.PI * 2,
        radial: 0.18 + Math.random() * 0.82,
        phase: Math.random() * Math.PI * 2,
        speed: 0.45 + Math.random() * 0.9,
        spin: Math.random() > 0.5 ? 1 : -1,
        size: 10 + Math.random() * 18,
        lift: (Math.random() - 0.5) * CELL * 0.7,
      }));
    });

    const hullSeeds = Array.from({ length: 9 }, () => ({
      angle: Math.random() * Math.PI * 2,
      phase: Math.random() * Math.PI * 2,
      radius: 0.62 + Math.random() * 0.46,
      size: 0.30 + Math.random() * 0.30,
      drift: 0.6 + Math.random() * 0.5,
    }));

    const coreSeeds = Array.from({ length: 6 }, () => ({
      angle: Math.random() * Math.PI * 2,
      phase: Math.random() * Math.PI * 2,
      radius: 0.20 + Math.random() * 0.34,
      size: 0.18 + Math.random() * 0.18,
      drift: 0.7 + Math.random() * 0.55,
    }));

    const fogColors = [0x130820, 0x1F0C34, 0x30125E, 0x432081];

    const life = Math.max(0.6, duration);
    this.addEffect({
      type: 'shadow_channel', life, maxLife: life,
      update: (dt, el) => {
        if (!bot.parent) return;
        const cx = bot.x;
        const cy = bot.y;
        const pulse = 0.84 + 0.16 * Math.sin(el * 7.5);
        const r = Math.max(CELL * 1.05, CELL * radiusTiles * 1.28) * 2;

        outer.clear();
        for (const hs of hullSeeds) {
          const a = hs.angle + Math.sin(el * hs.drift + hs.phase) * 0.45;
          const rr = r * hs.radius;
          const fx = cx + Math.cos(a) * rr;
          const fy = cy + Math.sin(a) * rr * 0.72;
          const sz = r * hs.size * (0.88 + 0.2 * Math.sin(el * 1.2 + hs.phase));
          outer.circle(fx, fy, sz).fill({ color: 0x130822, alpha: 0.08 * pulse });
          outer.circle(fx + Math.cos(a * 1.8) * 2, fy - 1, sz * 0.58).fill({ color: 0x1F0B35, alpha: 0.06 * pulse });
        }

        inner.clear();
        for (const cs of coreSeeds) {
          const a = cs.angle - Math.sin(el * cs.drift + cs.phase) * 0.42;
          const rr = r * cs.radius;
          const fx = cx + Math.cos(a) * rr;
          const fy = cy + Math.sin(a) * rr * 0.74;
          const sz = r * cs.size * (0.86 + 0.24 * Math.sin(el * 1.5 + cs.phase));
          inner.circle(fx, fy, sz).fill({ color: 0x2A1144, alpha: 0.07 * pulse });
          inner.circle(fx - Math.cos(a * 1.3) * 1.5, fy + 1, sz * 0.52).fill({ color: 0x451F86, alpha: 0.05 * pulse });
        }

        // Keep rune motion subtle so the effect reads as fog, not a spinning ring.
        swirl.clear();
        for (let i = 0; i < 6; i++) {
          const a0 = (i / 6) * Math.PI * 2 + el * 0.65;
          swirl.arc(cx, cy, r * 0.96, a0, a0 + 0.30).stroke({ color: 0x9E70C6, width: 1.4, alpha: 0.085 * pulse });
        }

        // Volumetric fog shell around the caster with irregular silhouette.
        for (let li = 0; li < fogLayers.length; li++) {
          const layer = fogLayers[li];
          const seeds = fogSeedLayers[li];
          const layerColor = fogColors[li % fogColors.length];
          const layerAlphaMul = 0.76 - li * 0.13;
          layer.clear();

          for (const seed of seeds) {
            const drift = el * seed.speed;
            const a = seed.baseAngle + drift * seed.spin + Math.sin(drift * 0.8 + seed.phase) * 0.55;
            const rr = r * (0.18 + seed.radial * 0.9);
            const fx = cx + Math.cos(a) * rr;
            const fy = cy + Math.sin(a) * rr * 0.78 + seed.lift + Math.sin(drift * 1.2 + seed.phase) * 2.5;
            const size = seed.size * (0.82 + 0.22 * Math.sin(drift * 1.1 + seed.phase));
            const alpha = Math.max(0.02, (0.04 + 0.045 * Math.sin(drift + seed.phase)) * pulse * layerAlphaMul);

            layer
              .circle(fx, fy, size)
              .fill({ color: layerColor, alpha })
              .circle(fx + Math.cos(a * 1.7) * 2, fy - 1, size * 0.56)
              .fill({ color: 0x5E2895, alpha: alpha * 0.52 });
          }
        }

        if (this.frameCount % 3 === 0) {
          const mote = this.acquire(this.particlePool);
          if (mote) {
            const a = Math.random() * Math.PI * 2;
            const mr = r * (0.12 + Math.random() * 1.0);
            let px = cx + Math.cos(a) * mr;
            let py = cy + Math.sin(a) * mr;
            const moteLife = 0.35;
            this.addEffect({
              type: 'shadow_mote', life: moteLife, maxLife: moteLife,
              update: (pdt, pel) => {
                px += Math.cos(a + Math.PI / 2) * 14 * pdt;
                py += Math.sin(a + Math.PI / 2) * 14 * pdt;
                const t = pel / moteLife;
                mote.clear().circle(px, py, 4.2 * (1 - t)).fill({ color: 0xC084FC, alpha: 0.66 * (1 - t) });
              },
              cleanup: () => this.free(mote),
            });
          }
        }
      },
      cleanup: () => {
        this.free(outer);
        this.free(inner);
        this.free(swirl);
        fogLayers.forEach(f => this.free(f));
      }
    });
  }

  private shadowStrikeTeleport(fromPos: [number, number], destPos: [number, number], target?: PIXI.Sprite) {
    const s = this.t2p(fromPos[0], fromPos[1]);
    const d = this.t2p(destPos[0], destPos[1]);

    const slash = this.acquire(this.boltPool);
    if (slash) {
      slash.blendMode = 'add';
      this.addEffect({
        type: 'shadow_slash', life: 0.22, maxLife: 0.22,
        update: (dt, el) => {
          const t = el / 0.22;
          const width = 7 * (1 - t);
          slash.clear()
            .moveTo(s.x, s.y)
            .lineTo(d.x, d.y)
            .stroke({ color: 0xB000FF, width, alpha: 0.8 * (1 - t) })
            .moveTo(s.x, s.y)
            .lineTo(d.x, d.y)
            .stroke({ color: 0xF3D6FF, width: Math.max(1, width * 0.45), alpha: 0.65 * (1 - t) });
        },
        cleanup: () => this.free(slash),
      });
    }

    this.poof(s.x, s.y, 0x5B21B6);
    this.poof(d.x, d.y, 0xA855F7);

    const impact = this.acquire(this.ringPool);
    if (impact) {
      impact.blendMode = 'add';
      this.addEffect({
        type: 'shadow_impact', life: 0.28, maxLife: 0.28,
        update: (dt, el) => {
          const t = el / 0.28;
          const ix = target ? target.x : d.x;
          const iy = target ? target.y : d.y;
          impact.clear()
            .circle(ix, iy, CELL * (0.25 + t * 0.9))
            .stroke({ color: 0xE9D5FF, width: 3, alpha: 0.8 * (1 - t) })
            .circle(ix, iy, CELL * 0.3)
            .fill({ color: 0x7E22CE, alpha: 0.3 * (1 - t) });
        },
        cleanup: () => this.free(impact),
      });
    }

    this.flashScreen(0.12);
  }

  private poof(x: number, y: number, color: number) {
    for (let i = 0; i < 8; i++) {
      const p = this.acquire(this.particlePool);
      if (!p) break;
      const a = Math.random() * Math.PI * 2, s = 30 + Math.random() * 40;
      let px = x, py = y;
      this.addEffect({ type: 'poof', life: 0.3, maxLife: 0.3, update: (dt, el) => { px += Math.cos(a) * s * dt; py += Math.sin(a) * s * dt; p.clear().circle(px, py, 4 * (1 - el / 0.3)).fill({ color, alpha: 1 - el / 0.3 }); }, cleanup: () => this.free(p) });
    }
  }

  // --- 8. Dash ---
  private dash(start: [number, number], end: [number, number], bot: PIXI.Sprite) {
    const s = this.t2p(start[0], start[1]);
    const e = this.t2p(end[0], end[1]);
    const dx = e.x - s.x;
    const dy = e.y - s.y;
    const dist = Math.hypot(dx, dy);
    const ang = Math.atan2(dy, dx);
    const nx = -Math.sin(ang);
    const ny = Math.cos(ang);

    const trail = this.acquire(this.arcPool);
    const core = this.acquire(this.boltPool);
    if (trail) trail.blendMode = 'add';
    if (core) core.blendMode = 'add';

    // Blink-style displacement streak (arcane lane linking start to destination).
    if (trail && core) {
      this.addEffect({
        type: 'dash_blink',
        life: 0.18,
        maxLife: 0.18,
        update: (dt, el) => {
          const t = el / 0.18;
          const fade = 1 - t;

          trail.clear();
          core.clear();

          const lane = Math.max(14, Math.min(26, dist * 0.12));
          const jitter = Math.sin(el * 70) * 2.5;

          trail.moveTo(s.x + nx * (lane + jitter), s.y + ny * (lane + jitter))
            .lineTo(e.x + nx * (lane * 0.72 + jitter), e.y + ny * (lane * 0.72 + jitter))
            .lineTo(e.x - nx * (lane * 0.72 - jitter), e.y - ny * (lane * 0.72 - jitter))
            .lineTo(s.x - nx * (lane - jitter), s.y - ny * (lane - jitter))
            .fill({ color: 0x7A4DFF, alpha: 0.3 * fade });

          this.drawJaggedBolt(
            core,
            { x: s.x, y: s.y },
            { x: e.x, y: e.y },
            8,
            10,
            0xC8B8FF,
            0.88 * fade,
            2.4,
          );

          core.moveTo(s.x, s.y).lineTo(e.x, e.y)
            .stroke({ color: 0xECF0FF, width: 1.1, alpha: 0.9 * fade });
        },
        cleanup: () => {
          this.free(trail);
          this.free(core);
        }
      });
    } else {
      if (trail) this.free(trail);
      if (core) this.free(core);
    }

    const burstAt = (x: number, y: number, baseColor: number) => {
      const ring = this.acquire(this.ringPool);
      if (ring) {
        ring.blendMode = 'add';
        this.addEffect({
          type: 'dash_burst',
          life: 0.2,
          maxLife: 0.2,
          update: (dt, el) => {
            const t = el / 0.2;
            ring.clear()
              .circle(x, y, CELL * (0.18 + t * 0.75))
              .stroke({ color: 0xD8D0FF, width: 2.4, alpha: 0.85 * (1 - t) })
              .circle(x, y, CELL * (0.08 + t * 0.34))
              .fill({ color: baseColor, alpha: 0.22 * (1 - t) });
          },
          cleanup: () => this.free(ring)
        });
      }

      for (let i = 0; i < 12; i++) {
        const p = this.acquire(this.particlePool);
        if (!p) break;
        const a = (i / 12) * Math.PI * 2 + (Math.random() - 0.5) * 0.25;
        const speed = 90 + Math.random() * 90;
        const life = 0.24 + Math.random() * 0.08;
        let px = x;
        let py = y;

        this.addEffect({
          type: 'dash_particle',
          life,
          maxLife: life,
          update: (pdt, pel) => {
            px += Math.cos(a) * speed * pdt;
            py += Math.sin(a) * speed * pdt;
            const t = pel / life;
            p.clear().circle(px, py, 2.8 * (1 - t)).fill({ color: baseColor, alpha: 0.92 * (1 - t) });
          },
          cleanup: () => this.free(p)
        });
      }
    };

    burstAt(s.x, s.y, 0x9B7BFF);
    burstAt(e.x, e.y, 0xD5CCFF);
  }

  private phaseShift(bot: PIXI.Sprite, duration: number) {
    const phaseScale = 2;

    const aura = this.acquire(this.wispPool);
    const portalRim = this.acquire(this.ringPool);
    const dimensionalField = this.acquire(this.arcPool);
    const riftVeil = this.acquire(this.arcPool);

    const wisps = [
      this.acquire(this.wispPool), this.acquire(this.wispPool), this.acquire(this.wispPool),
      this.acquire(this.wispPool), this.acquire(this.wispPool), this.acquire(this.wispPool),
    ].filter(Boolean) as PIXI.Graphics[];

    const fogLayers = [
      this.acquire(this.wispPool),
      this.acquire(this.wispPool),
      this.acquire(this.wispPool),
      this.acquire(this.wispPool),
    ].filter(Boolean) as PIXI.Graphics[];

    if (!aura || !portalRim || !dimensionalField || !riftVeil || wisps.length < 4 || fogLayers.length < 3) {
      if (aura) this.free(aura);
      if (portalRim) this.free(portalRim);
      if (dimensionalField) this.free(dimensionalField);
      if (riftVeil) this.free(riftVeil);
      wisps.forEach(w => this.free(w));
      fogLayers.forEach(f => this.free(f));
      return;
    }

    aura.blendMode = 'add';
    portalRim.blendMode = 'add';
    dimensionalField.blendMode = 'add';
    riftVeil.blendMode = 'add';
    wisps.forEach(w => { w.blendMode = 'add'; });
    fogLayers.forEach(f => { f.blendMode = 'normal'; });

    const fogSeedLayers = fogLayers.map((_, layerIdx) => {
      const blobs = 11 + layerIdx * 2;
      return Array.from({ length: blobs }, () => ({
        baseAngle: Math.random() * Math.PI * 2,
        radial: 0.18 + Math.random() * 0.82,
        phase: Math.random() * Math.PI * 2,
        speed: 0.55 + Math.random() * 0.95,
        size: (11 + Math.random() * 22) * phaseScale,
        lift: (Math.random() - 0.5) * CELL * 0.9 * phaseScale,
      }));
    });

    this.addEffect({
      type: 'phase_shift',
      life: duration,
      maxLife: duration,
      update: (dt, el) => {
        if (!bot.parent) return;

        const scale = phaseScale;
        const pulse = 0.72 + 0.28 * Math.sin(el * 6.8);
        const cx = bot.x;
        const cy = bot.y;

        aura.clear();
        aura.circle(cx, cy, CELL * (0.30 + 0.05 * Math.sin(el * 8.5)) * scale)
          .fill({ color: 0xE9C9FF, alpha: 0.34 * pulse });
        aura.circle(cx, cy - CELL * 0.06 * scale, CELL * (0.62 + 0.08 * Math.sin(el * 5.2)) * scale)
          .fill({ color: 0xA855F7, alpha: 0.24 * pulse });
        aura.circle(cx, cy - CELL * 0.12 * scale, CELL * (0.92 + 0.09 * Math.sin(el * 3.9)) * scale)
          .fill({ color: 0x3B0764, alpha: 0.14 * pulse });

        portalRim.clear();
        const rimR = CELL * (0.84 + 0.05 * Math.sin(el * 4.6)) * scale;
        portalRim.circle(cx, cy, rimR)
          .stroke({ color: 0xC084FC, width: 2.8, alpha: 0.58 * pulse });
        for (let i = 0; i < 8; i++) {
          const a0 = (i / 8) * Math.PI * 2 + el * 1.35;
          const a1 = a0 + 0.22 + 0.08 * Math.sin(el * 7.2 + i);
          portalRim.arc(cx, cy, rimR * (0.76 + (i % 3) * 0.08), a0, a1)
            .stroke({ color: 0xE9D5FF, width: 1.5, alpha: 0.38 * pulse });
        }

        dimensionalField.clear();
        for (let i = 0; i < 6; i++) {
          const a = (i / 6) * Math.PI * 2 + el * 0.8;
          const rr = CELL * (0.35 + 0.46 * Math.abs(Math.sin(el * 1.9 + i))) * scale;
          const px = cx + Math.cos(a) * rr;
          const py = cy + Math.sin(a) * rr * 0.72;
          const sz = CELL * (0.2 + 0.1 * Math.sin(el * 3.3 + i)) * scale;
          dimensionalField.circle(px, py, sz)
            .fill({ color: i % 2 === 0 ? 0x6D28D9 : 0x4C1D95, alpha: 0.18 * pulse });
        }

        riftVeil.clear();
        for (let i = 0; i < 5; i++) {
          const a = (i / 5) * Math.PI * 2 - el * 1.1;
          const inner = CELL * 0.16 * scale;
          const outer = CELL * (0.5 + 0.2 * Math.sin(el * 5 + i)) * scale;
          riftVeil.moveTo(cx + Math.cos(a) * inner, cy + Math.sin(a) * inner)
            .lineTo(cx + Math.cos(a + 0.18) * outer, cy + Math.sin(a + 0.18) * outer)
            .stroke({ color: 0xD8B4FE, width: 1.2, alpha: 0.32 * pulse });
        }

        for (let li = 0; li < fogLayers.length; li++) {
          const layer = fogLayers[li];
          const seeds = fogSeedLayers[li];
          const baseColor = li % 2 === 0 ? 0x2E1065 : 0x4C1D95;
          const glowColor = li % 2 === 0 ? 0x7E22CE : 0xA855F7;
          const layerAlphaMul = 0.84 - li * 0.14;
          layer.clear();

          for (const seed of seeds) {
            const drift = el * seed.speed;
            const a = seed.baseAngle + Math.sin(drift + seed.phase) * 0.55;
            const rr = CELL * (0.28 + seed.radial * 1.1) * scale;
            const fx = cx + Math.cos(a) * rr;
            const fy = cy + Math.sin(a) * rr * 0.72 + seed.lift + Math.sin(drift * 1.25 + seed.phase) * 2.8 * scale;
            const sz = seed.size * (0.82 + 0.26 * Math.sin(drift * 1.1 + seed.phase));
            const alpha = Math.max(0.03, (0.06 + 0.06 * Math.sin(drift + seed.phase)) * pulse * layerAlphaMul);

            layer.circle(fx, fy, sz).fill({ color: baseColor, alpha });
            layer.circle(fx + Math.cos(a * 1.7) * 2 * scale, fy - 1 * scale, sz * 0.56).fill({ color: glowColor, alpha: alpha * 0.56 });
          }
        }

        for (let i = 0; i < wisps.length; i++) {
          const w = wisps[i];
          const orbit = el * (1.7 + i * 0.33);
          const ra = CELL * (0.24 + i * 0.08) * scale;
          const ox = Math.cos(orbit + i * 1.8) * ra;
          const oy = Math.sin(orbit * 1.18 + i * 1.45) * ra * 0.64;
          const tail = CELL * (0.2 + i * 0.05) * scale;
          const dir = orbit + Math.PI / 2;
          w.clear();
          w.moveTo(cx + ox, cy + oy)
            .lineTo(cx + ox - Math.cos(dir) * tail, cy + oy - Math.sin(dir) * tail)
            .stroke({ color: i % 2 === 0 ? 0xE9C9FF : 0xA855F7, width: Math.max(1, 2.2 - i * 0.18), alpha: Math.max(0.16, 0.56 - i * 0.06) * pulse });
        }

        if (this.frameCount % 2 === 0) {
          for (let k = 0; k < 3; k++) {
            const mote = this.acquire(this.particlePool);
            if (!mote) break;
            const a = Math.random() * Math.PI * 2;
            const rr = CELL * (0.1 + Math.random() * 0.42) * scale;
            const lifeM = 0.28 + Math.random() * 0.12;
            let mx = cx + Math.cos(a) * rr;
            let my = cy + Math.sin(a) * rr;
            const rise = (16 + Math.random() * 28) * scale;
            const outward = (14 + Math.random() * 28) * scale;

            this.addEffect({
              type: 'phase_mote',
              life: lifeM,
              maxLife: lifeM,
              update: (mdt, mel) => {
                mx += Math.cos(a) * outward * mdt + Math.sin(mel * 20 + a) * 6 * scale * mdt;
                my += Math.sin(a) * outward * 0.55 * mdt - rise * mdt;
                const t = mel / lifeM;
                mote.clear().circle(mx, my, (2.2 + Math.sin(mel * 24) * 0.4) * scale * (1 - t))
                  .fill({ color: k % 2 === 0 ? 0xF3E8FF : 0xC084FC, alpha: 0.9 * (1 - t) });
              },
              cleanup: () => this.free(mote)
            });
          }
        }
      },
      cleanup: () => {
        this.free(aura);
        this.free(portalRim);
        this.free(dimensionalField);
        this.free(riftVeil);
        wisps.forEach(w => this.free(w));
        fogLayers.forEach(f => this.free(f));
      }
    });
  }

  // --- 9. Stone Skin ---
  private stoneSkin(bot: PIXI.Sprite, duration: number) {
    this.addEffect({
      type: 'stone', life: duration, maxLife: duration,
      update: (dt, el) => {
        if (!bot.parent) return;

        if (this.frameCount % 5 === 0) {
          const mote = this.acquire(this.particlePool);
          if (mote) {
            const a = Math.random() * Math.PI * 2;
            const rr = CELL * (0.28 + Math.random() * 0.26);
            let mx = bot.x + Math.cos(a) * rr;
            let my = bot.y + Math.sin(a) * rr;
            const lifeM = 0.22;
            this.addEffect({
              type: 'stone_mote', life: lifeM, maxLife: lifeM,
              update: (mdt, mel) => {
                mx += Math.cos(a) * 9 * mdt;
                my += Math.sin(a) * 9 * mdt - 6 * mdt;
                const mt = mel / lifeM;
                mote.clear().circle(mx, my, 2.6 * (1 - mt)).fill({ color: 0xA0A0A0, alpha: 0.8 * (1 - mt) });
              },
              cleanup: () => this.free(mote)
            });
          }
        }
      },
      cleanup: () => { }
    });
  }

  // --- 10. Barrier Wall ---
  private barrierWall(botSprite: PIXI.Sprite, positions: [number, number][], duration: number) {
    const shell = this.acquire(this.arcPool);
    const glow = this.acquire(this.arcPool);
    const crackle = this.acquire(this.boltPool);
    if (!shell || !glow || !crackle) {
      if (shell) this.free(shell);
      if (glow) this.free(glow);
      if (crackle) this.free(crackle);
      return;
    }

    shell.blendMode = 'normal';
    glow.blendMode = 'add';
    crackle.blendMode = 'add';

    const cx = positions.reduce((s, p) => s + p[0], 0) / positions.length * CELL + CELL / 2;
    const cy = positions.reduce((s, p) => s + p[1], 0) / positions.length * CELL + CELL / 2;

    this.addEffect({
      type: 'barrier', life: duration, maxLife: duration,
      update: (dt, el) => {
        if (!botSprite.parent) return;

        const angle = Math.atan2(cy - botSprite.y, cx - botSprite.x);
        const spread = Math.PI / 2.2;
        const r = CELL * 6.0;
        const pulse = 0.8 + 0.2 * Math.sin(el * 6.2);

        shell.x = botSprite.x;
        shell.y = botSprite.y;
        glow.x = botSprite.x;
        glow.y = botSprite.y;
        crackle.x = botSprite.x;
        crackle.y = botSprite.y;

        shell.clear();
        glow.clear();
        crackle.clear();

        // Layered cone body (same style direction as original, but richer).
        shell.moveTo(0, 0)
          .arc(0, 0, r, angle - spread, angle + spread)
          .lineTo(0, 0)
          .fill({ color: 0x0d2f74, alpha: 0.16 * pulse });

        shell.moveTo(0, 0)
          .arc(0, 0, r * 0.88, angle - spread * 0.93, angle + spread * 0.93)
          .lineTo(0, 0)
          .fill({ color: 0x1b4ea6, alpha: 0.13 * pulse });

        shell.arc(0, 0, r * 0.99, angle - spread, angle + spread)
          .stroke({ color: 0x9dd4ff, width: 3.8, alpha: 0.62 * pulse });

        shell.arc(0, 0, r * 0.82, angle - spread * 0.9, angle + spread * 0.9)
          .stroke({ color: 0x5ea7ff, width: 2.1, alpha: 0.5 * pulse });

        // Moving charge bands across the cone face.
        for (let i = 0; i < 4; i++) {
          const rr = r * (0.38 + i * 0.12 + Math.sin(el * 2.8 + i) * 0.02);
          const bandSpread = spread * (0.7 + i * 0.06);
          const a0 = angle - bandSpread + Math.sin(el * 4.2 + i) * 0.07;
          const a1 = a0 + 0.24 + Math.sin(el * 3.1 + i * 1.4) * 0.08;
          glow.arc(0, 0, rr, a0, a1)
            .stroke({ color: 0xd7f0ff, width: 2.0 - i * 0.2, alpha: (0.5 - i * 0.08) * pulse });
        }

        // Electric crackle filaments on the rim.
        for (let i = 0; i < 3; i++) {
          const p0 = Math.random();
          const p1 = Math.min(1, p0 + 0.14 + Math.random() * 0.18);
          const a0 = angle - spread + p0 * spread * 2;
          const a1 = angle - spread + p1 * spread * 2;
          const r0 = r * (0.74 + Math.random() * 0.18);
          const r1 = r * (0.78 + Math.random() * 0.2);
          this.drawJaggedBolt(
            crackle,
            { x: Math.cos(a0) * r0, y: Math.sin(a0) * r0 },
            { x: Math.cos(a1) * r1, y: Math.sin(a1) * r1 },
            4,
            8,
            0xc8f1ff,
            0.46 * pulse,
            1.5
          );
        }

        if (this.frameCount % 4 === 0) {
          const spark = this.acquire(this.particlePool);
          if (spark) {
            const a = angle - spread + Math.random() * spread * 2;
            const rr = r * (0.72 + Math.random() * 0.22);
            let sx = botSprite.x + Math.cos(a) * rr;
            let sy = botSprite.y + Math.sin(a) * rr;
            const lifeS = 0.24;
            const vx = Math.cos(a + Math.PI / 2) * (14 + Math.random() * 16);
            const vy = Math.sin(a + Math.PI / 2) * (14 + Math.random() * 16);
            this.addEffect({
              type: 'barrier_spark', life: lifeS, maxLife: lifeS,
              update: (sdt, sel) => {
                sx += vx * sdt;
                sy += vy * sdt;
                const st = sel / lifeS;
                spark.clear().circle(sx, sy, 2.4 * (1 - st)).fill({ color: 0xbfefff, alpha: 0.85 * (1 - st) });
              },
              cleanup: () => this.free(spark)
            });
          }
        }
      },
      cleanup: () => {
        this.free(shell);
        this.free(glow);
        this.free(crackle);
      }
    });
  }

  // --- 11-16: Elemental/Arcane ---
  private rockSlide(p: [number, number]) { const d = this.t2p(p[0], p[1]); this.poof(d.x, d.y, 0x554433); }
  private earthQuake(p: [number, number]) { const d = this.t2p(p[0], p[1]); this.poof(d.x, d.y, 0x443322); }
  private waterPulse(p: [number, number]) { const d = this.t2p(p[0], p[1]); this.poof(d.x, d.y, 0x00AAFF); }
  private frostNova(p: [number, number]) { const d = this.t2p(p[0], p[1]); this.poof(d.x, d.y, 0xAAEEFF); }
  private magicMissile(s: [number, number], d: [number, number]) { const sp = this.t2p(s[0], s[1]), dp = this.t2p(d[0], d[1]); this.poof(dp.x, dp.y, 0xAA44FF); }
  private arcaneBlast(p: [number, number]) { const d = this.t2p(p[0], p[1]); this.poof(d.x, d.y, 0xCC44FF); }

  // --- 17. Meditation ---
  private meditation(bot: PIXI.Sprite, duration: number) {
    const ring = this.acquire(this.ringPool);
    if (!ring) return;
    this.addEffect({ type: 'med', life: duration, maxLife: duration, update: () => { if (bot.parent) ring.clear().circle(bot.x, bot.y, 25).stroke({ color: 0x00FF88, width: 2 }); }, cleanup: () => this.free(ring) });
  }

  // --- 18. Life Sap ---
  private lifeSapBeam(s: PIXI.Sprite, t: PIXI.Sprite) {
    const bolt = this.acquire(this.boltPool);
    if (!bolt) return;
    this.addEffect({ type: 'sap', life: 0.5, maxLife: 0.5, update: () => { if (s.parent && t.parent) { bolt.clear().moveTo(s.x, s.y).lineTo(t.x, t.y).stroke({ color: 0xFF0044, width: 3 }); } }, cleanup: () => this.free(bolt) });
  }

  // --- 19. Spirit Bomb ---
  private spiritBombCharge(centerPos: [number, number]) {
    this.stopSpiritBombSounds();
    this.playSfx('/sounds/vanish.mp3');

    let chargingAudio: HTMLAudioElement | null = null;
    let particlesStarted = false;

    // Slight delay for the other sounds to let vanish feel "instant" and distinct
    setTimeout(() => {
      // Check if we are still in the charging phase (or if sounds were stopped)
      if (this.activeSpiritBombSounds.length > 0) {
        chargingAudio = this.playSfx('/sounds/charging.mp3', false, 1.0);
        this.playSfx('/sounds/give_energy.mp3', false, 1.0);
      }
    }, 200);

    const p = this.t2p(centerPos[0], centerPos[1]);
    const chargeOrb = this.acquire(this.ringPool);
    const aura = this.acquire(this.ringPool);
    const duration = 999; // Stays active until cancelled

    // Goku Sprite setup
    const gokuSprite = new PIXI.Sprite();
    gokuSprite.anchor.set(0.22, 0.1); // Anchor slightly below top so hands overlap
    gokuSprite.scale.set(2); // Make Goku larger
    gokuSprite.x = p.x;
    gokuSprite.y = p.y;
    this.overlayContainer.addChild(gokuSprite);

    if (chargeOrb && aura) {
      chargeOrb.blendMode = 'add';
      aura.blendMode = 'add';

      this.addEffect({
        type: 'spirit_bomb_charge', life: duration, maxLife: duration,
        update: (dt, el) => {
          // Trigger charging_particles towards the end of charging.mp3
          if (chargingAudio && !particlesStarted && chargingAudio.duration > 0 && chargingAudio.currentTime > chargingAudio.duration - 2.0) {
            particlesStarted = true;
            this.playSfx('/sounds/charging_particles.mp3', true, 1.0);
          }

          // Force a smooth loop by resetting slightly before the true end (avoids browser gap)
          this.activeSpiritBombSounds.forEach(s => {
            if (s.src.includes('charging_particles.mp3')) {
              if (s.duration > 0 && s.currentTime > s.duration - 0.1) {
                s.currentTime = 0;
              }
            }
          });
          // Goku Animation Update
          let frame = 5;
          if (el < 0.2) frame = 1;
          else if (el < 0.4) frame = 2;
          else if (el < 0.6) frame = 3;
          else if (el < 1.5) frame = 4;

          PIXI.Assets.load(`/sprites/goku/spirit_bomb_${frame}_no_bg.png`)
            .then(tex => {
              if (!gokuSprite.destroyed) gokuSprite.texture = tex;
            }).catch(() => { });

          // Visuals max out at 3.0s (requested: exactly 3 seconds)
          const t = Math.min(1, el / 3.0);
          const radius = t * 450; // DBZ spirit bomb grows HUGE
          const pulse = 1 + 0.05 * Math.sin(el * 25);
          const r = radius * pulse;

          // Goku follows the bottom of the bomb
          gokuSprite.y = p.y + r * 0.9;

          chargeOrb.clear();
          chargeOrb.x = p.x;
          chargeOrb.y = p.y;
          chargeOrb.scale.set(1.1, 1.0); // Make it slightly wider

          // Draw only the bottom half of the circle
          chargeOrb.moveTo(-r, 0);
          chargeOrb.arc(0, 0, r, Math.PI, 0, true); // Math.PI to 0 anti-clockwise is bottom half
          chargeOrb.lineTo(0, 0);
          chargeOrb.fill({ color: 0x00D9FF, alpha: 0.85 });

          chargeOrb.moveTo(-r * 0.7, 0);
          chargeOrb.arc(0, 0, r * 0.7, Math.PI, 0, true);
          chargeOrb.lineTo(0, 0);
          chargeOrb.fill({ color: 0xFFFFFF, alpha: 1.0 });

          aura.clear();
          aura.x = p.x;
          aura.y = p.y;
          aura.scale.set(1.1, 1.0);
          aura.moveTo(-r * 1.5, 0);
          aura.arc(0, 0, r * 1.5, Math.PI, 0, true);
          aura.lineTo(0, 0);
          aura.fill({ color: 0x0066FF, alpha: 0.3 * (1 - t * 0.5) });

          // Energy particles flying inwards to power it up (only from bottom half)
          if (this.frameCount % 2 === 0 && t < 1) { // Stop spawning new particles once fully charged
            const part = this.acquire(this.particlePool);
            if (part) {
              const ang = Math.random() * Math.PI; // 0 to PI is bottom half
              const dist = radius + 150 + Math.random() * 200;
              let px = p.x + Math.cos(ang) * dist;
              let py = p.y + Math.sin(ang) * dist;
              const pLife = 0.5 + Math.random() * 0.3;
              this.addEffect({
                type: 'sb_part', life: pLife, maxLife: pLife,
                update: (pdt, pel) => {
                  const pt = pel / pLife;
                  const curDist = dist * (1 - Math.pow(pt, 1.5));
                  px = p.x + Math.cos(ang) * curDist;
                  py = p.y + Math.sin(ang) * curDist;
                  part.clear().circle(px, py, 4).fill({ color: 0xAADDFF, alpha: 1 - pt });
                },
                cleanup: () => this.free(part)
              });
            }
          }
        },
        cleanup: () => {
          this.stopSpiritBombSounds();
          if (gokuSprite.parent) gokuSprite.parent.removeChild(gokuSprite);
          gokuSprite.destroy();
          this.free(chargeOrb);
          this.free(aura);
        }
      });
    }
  }

  private spiritBombThrow(startPos: [number, number], targetPos: [number, number]) {
    this.stopSpiritBombSounds();
    this.playSfx('/sounds/throwing.mp3');

    const sp = this.t2p(startPos[0], startPos[1]);
    const tp = this.t2p(targetPos[0], targetPos[1]);
    const orb = this.acquire(this.ringPool);
    const duration = 999; // Stays active until cancelled

    // Goku Sprite setup
    const gokuSprite = new PIXI.Sprite();
    gokuSprite.anchor.set(0.5, 0.1);
    gokuSprite.scale.set(2);
    gokuSprite.x = sp.x;
    gokuSprite.y = sp.y + 450 * 0.9;
    this.overlayContainer.addChild(gokuSprite);

    if (orb) {
      orb.blendMode = 'add';
      this.addEffect({
        type: 'spirit_bomb_throw', life: duration, maxLife: duration,
        update: (dt, el) => {
          // Goku Animation Update
          let frame = 1;
          if (el < 0.1) frame = 6;
          else if (el < 0.2) frame = 7;
          else if (el < 0.3) frame = 8;
          else if (el < 0.4) frame = 9;

          PIXI.Assets.load(`/sprites/goku/spirit_bomb_${frame}_no_bg.png`)
            .then(tex => {
              if (!gokuSprite.destroyed) gokuSprite.texture = tex;
            }).catch(() => { });

          const t = Math.min(1, el / 0.4); // Visuals complete travel quickly to match 5-turn explosion
          const x = sp.x + (tp.x - sp.x) * t;
          const y = sp.y + (tp.y - sp.y) * t;
          const radius = 450; // Max size from charging
          const pulse = 1 + 0.05 * Math.sin(el * 25);
          const r = radius * pulse;

          // Now draw the FULL circle as it is being thrown
          orb.clear();
          orb.x = x;
          orb.y = y;
          orb.scale.set(1.1, 1.0); // Make it slightly wider
          orb.circle(0, 0, r).fill({ color: 0x00D9FF, alpha: 0.85 })
            .circle(0, 0, r * 0.7).fill({ color: 0xFFFFFF, alpha: 1.0 })
            .circle(0, 0, r * 1.5).fill({ color: 0x0066FF, alpha: 0.3 });
        },
        cleanup: () => {
          if (gokuSprite.parent) gokuSprite.parent.removeChild(gokuSprite);
          gokuSprite.destroy();
          this.free(orb);
        }
      });
    }
  }

  private spiritBombExplode(centerPos: [number, number]) {
    this.stopSpiritBombSounds();
    this.playSfx('/sounds/impact.mp3');

    const p = this.t2p(centerPos[0], centerPos[1]);
    const explosion = this.acquire(this.ringPool);
    const duration = 1.0;

    if (explosion) {
      explosion.blendMode = 'add';
      this.addEffect({
        type: 'spirit_bomb_explode', life: duration, maxLife: duration,
        update: (dt, el) => {
          const t = el / duration;
          const radius = 2500 * Math.pow(t, 0.3); // Massive explosion

          explosion.clear();
          // Draw massive explosion covering the right side. 
          // p is around (0.75 * w). We just draw a huge circle that encompasses it all.
          explosion.circle(p.x, p.y, radius);
          explosion.fill({ color: 0xFFFFFF, alpha: Math.max(0, 1.0 * (1 - t)) });

          // Core blast
          explosion.circle(p.x, p.y, radius * 0.8);
          explosion.fill({ color: 0x00D9FF, alpha: Math.max(0, 0.8 * (1 - t)) });

          // Flash screen for epic impact
          if (t < 0.3) {
            this.flashScreen(1.0 * (1 - t / 0.3));
          }
        },
        cleanup: () => this.free(explosion)
      });
    }
  }

  // --- Helpers ---
  private scorchDecal(x: number, y: number, rad: number) {
    const s = this.acquire(this.decalPool);
    if (s) { s.clear().circle(x, y, rad).fill({ color: 0x000000, alpha: 0.4 }); this.addDecal(s); }
  }

  private flashScreen(alpha: number) {
    this.screenFlashGfx.visible = true;
    this.screenFlashGfx.alpha = alpha;
    this.screenFlashGfx.clear().rect(0, 0, 2000, 2000).fill({ color: 0xFFFFFF });
  }

  private drawJaggedBolt(gfx: PIXI.Graphics, from: { x: number, y: number }, to: { x: number, y: number }, segments: number, spread: number, color: number, alpha: number, width: number = 2) {
    const dx = to.x - from.x, dy = to.y - from.y, dist = Math.hypot(dx, dy), ang = Math.atan2(dy, dx), step = dist / segments;
    gfx.moveTo(from.x, from.y);
    for (let i = 1; i < segments; i++) {
      const tx = from.x + Math.cos(ang) * step * i + Math.cos(ang + Math.PI / 2) * (Math.random() - 0.5) * spread * 2;
      const ty = from.y + Math.sin(ang) * step * i + Math.sin(ang + Math.PI / 2) * (Math.random() - 0.5) * spread * 2;
      gfx.lineTo(tx, ty);
    }
    gfx.lineTo(to.x, to.y);
    gfx.stroke({ color, width, alpha });
  }

  private drawChaoticLightningStrike(
    gfx: PIXI.Graphics,
    from: { x: number, y: number },
    to: { x: number, y: number },
    elapsed: number,
    life: number,
    branchCount: number,
    intensity: number,
  ) {
    const t = elapsed / life;
    const alphaFalloff = 1 - t;

    this.drawJaggedBolt(gfx, from, to, 14, 46, 0x2E77FF, 0.45 * alphaFalloff, 11 * intensity);
    this.drawJaggedBolt(gfx, from, to, 12, 34, 0x6FD8FF, 0.80 * alphaFalloff, 6 * intensity);
    this.drawJaggedBolt(gfx, from, to, 10, 20, 0xF3FDFF, 0.98 * alphaFalloff, 2.8 * intensity);

    for (let i = 0; i < branchCount; i++) {
      const p = 0.2 + Math.random() * 0.65;
      const sx = from.x + (to.x - from.x) * p + (Math.random() - 0.5) * 20;
      const sy = from.y + (to.y - from.y) * p;
      const branchAng = Math.atan2(to.y - from.y, to.x - from.x) + (Math.random() - 0.5) * 1.8;
      const len = CELL * (0.7 + Math.random() * 1.1);
      const ex = sx + Math.cos(branchAng) * len;
      const ey = sy + Math.sin(branchAng) * len;
      this.drawJaggedBolt(gfx, { x: sx, y: sy }, { x: ex, y: ey }, 5, 18, 0xA6EEFF, 0.6 * alphaFalloff, 1.8 * intensity);
    }

    const impactR = CELL * (0.16 + 0.6 * t);
    gfx.circle(to.x, to.y, impactR).stroke({ color: 0xDDFBFF, width: 2.6 * intensity, alpha: 0.85 * alphaFalloff });
    for (let i = 0; i < 6; i++) {
      const a = (i / 6) * Math.PI * 2 + elapsed * 28;
      const r0 = CELL * 0.08;
      const r1 = CELL * (0.26 + 0.22 * Math.sin(elapsed * 36 + i));
      gfx.moveTo(to.x + Math.cos(a) * r0, to.y + Math.sin(a) * r0)
        .lineTo(to.x + Math.cos(a) * r1, to.y + Math.sin(a) * r1)
        .stroke({ color: 0xBFEFFF, width: 1.4 * intensity, alpha: 0.72 * alphaFalloff });
    }
  }

  public destroy() {
    [this.particlePool, this.boltPool, this.ringPool, this.decalPool, this.wispPool, this.arcPool].forEach(pool => pool.forEach(g => g.destroy()));
    this.screenFlashGfx.destroy();
  }
}
