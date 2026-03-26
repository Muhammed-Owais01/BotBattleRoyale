import * as PIXI from 'pixi.js';

let CELL = 48; // Updated by constructor

export interface VfxEvent {
  type: string;
  skillId?: string;
  pos?: [number, number];
  startPos?: [number, number];
  endPos?: [number, number];
  targetPos?: [number, number];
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
  particle: 400,
  bolt: 30,
  ring: 40,
  decal: 30,
  wisp: 80,
  arc: 15,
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

  public effectsContainer: PIXI.Container;
  public decalsContainer: PIXI.Container;
  public overlayContainer: PIXI.Container;
  private screenFlashGfx: PIXI.Graphics;

  private activeHeavyEffects = 0;
  private readonly MAX_HEAVY = 4;

  private activeEffects: ActiveEffect[] = [];
  private decalsQueue: PIXI.Graphics[] = [];

  private frameCount = 0;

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
      else if (evt.type === 'skill_teleport' && evt.skillId === 'shadow_strike' && evt.bot) {
        const sprite = getBotSprite(evt.bot);
        if (sprite && evt.toPos) this.shadowStrike(sprite, evt.toPos, evt.target ? getBotSprite(evt.target) : undefined);
      } 
      // 8. Dash
      else if (evt.type === 'skill_dash' && evt.bot) {
        const sprite = getBotSprite(evt.bot);
        if (sprite && evt.startPos && evt.endPos) this.dash(evt.startPos, evt.endPos, sprite);
      } 
      // 9. Stone Skin
      else if (evt.type === 'skill_buff' && evt.skillId === 'stone_skin' && evt.bot) {
        const sprite = getBotSprite(evt.bot);
        if (sprite) this.stoneSkin(sprite, evt.duration || 5);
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
    const dist = Math.hypot(d.x - s.x, d.y - s.y);
    const life = Math.min(0.6, dist / 400);
    const angle = Math.atan2(d.y - s.y, d.x - s.x);

    this.addEffect({
      type: 'fireball', life, maxLife: life,
      update: (dt, el) => {
        const t = el / life;
        const cx = s.x + (d.x - s.x) * t;
        const cy = s.y + (d.y - s.y) * t;
        gfx.clear().circle(cx, cy, 10).fill({color: 0xFF4400, alpha: 1})
                   .circle(cx, cy, 6).fill({color: 0xFFAA00})
                   .circle(cx, cy, 3).fill({color: 0xFFFFFF});
        
        if (this.frameCount % 2 === 0) {
           const p = this.acquire(this.particlePool);
           if (p) {
              const pa = angle + Math.PI + (Math.random()-0.5)*0.5;
              this.addEffect({
                 type:'fb_p', life: 0.3, maxLife: 0.3,
                 update: (pdt, pel) => { p.clear().circle(cx, cy, 4*(1-pel/0.3)).fill({color: 0xFF6600, alpha: 1-pel/0.3}); },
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
          update: (dt, el) => ring.clear().circle(p.x, p.y, (el/0.3)*60).stroke({color: 0xFF6600, width: 4, alpha: 1-el/0.3}),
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
        ember.clear().circle(curX, curY, 12).fill({color: 0xFF4400, alpha: 0.3})
                   .circle(curX, curY, 7).fill({color: 0xFFAA00})
                   .circle(curX, curY, 3).fill({color: 0xFFFFFF});
        if (this.frameCount % 2 === 0) {
          const p = this.acquire(this.particlePool);
          if (p) {
             const isSpark = Math.random() > 0.4;
             const pLife = 0.4 + Math.random()*0.3;
             this.addEffect({
                type:'ember_trail', life: pLife, maxLife: pLife,
                update: (pdt, pel) => { 
                  p.clear().circle(curX + (Math.random()-0.5)*4, curY + (Math.random()-0.5)*4, (isSpark ? 3 : 5) * (1-pel/pLife))
                           .fill({color: isSpark ? 0xFF9900 : 0x222222, alpha: 0.8*(1-pel/pLife)}); 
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
    if (flash) this.addEffect({ type:'e_land', life:0.25, maxLife:0.25, update:(dt,el)=>flash.clear().circle(p.x,p.y,(el/0.25)*CELL*1.5).fill({color:0xFFAA00, alpha:0.6*(1-el/0.25)}), cleanup:()=>this.free(flash)});
    
    // Large spark burst
    for(let i=0; i<15; i++) {
      const g = this.acquire(this.particlePool);
      if (g) {
        const a = Math.random()*Math.PI*2, s = 60+Math.random()*100;
        let px = p.x, py = p.y;
        this.addEffect({ type:'e_burst', life:0.5, maxLife:0.5, update:(dt,el)=> { px+=Math.cos(a)*s*dt; py+=Math.sin(a)*s*dt; g.clear().circle(px, py, 4*(1-el/0.5)).fill({color:0xFF8800, alpha:1-el/0.5}); }, cleanup:()=>this.free(g)});
      }
    }
    this.scorchDecal(p.x, p.y, 16);
  }

  // --- 3. Inferno Wave ---
  private infernoWave(bx: number, by: number, affectedCells: [number, number][]) {
    const layers = [this.acquire(this.arcPool), this.acquire(this.arcPool), this.acquire(this.arcPool), this.acquire(this.arcPool)];
    layers.forEach(l => { if (l) l.blendMode = 'add'; });
    const maxDist = CELL * 5;
    let angle = 0;
    if (affectedCells.length > 0) {
      const cx = affectedCells.reduce((s, c) => s + c[0], 0) / affectedCells.length * CELL + CELL/2;
      const cy = affectedCells.reduce((s, c) => s + c[1], 0) / affectedCells.length * CELL + CELL/2;
      angle = Math.atan2(cy - by, cx - bx);
    }
    this.addEffect({
      type: 'inferno', life: 1.2, maxLife: 1.2,
      update: (dt, el) => {
        const t = el/1.2, rad = maxDist*t, spread = (Math.PI/5.5)+(Math.PI/2)*t, f = 0.85+0.25*Math.sin(el*30);
        
        layers.forEach((l, i) => {
          if (!l) return;
          l.clear();
          l.x = bx; 
          l.y = by;
          
          if (i === 0) l.moveTo(0,0).arc(0,0,rad,angle-spread,angle+spread).lineTo(0,0).fill({color:0x551100, alpha:0.4*f});
          if (i === 1) l.moveTo(0,0).arc(0,0,rad*0.9,angle-spread*0.8,angle+spread*0.8).lineTo(0,0).fill({color:0xFF3300, alpha:0.5*f});
          if (i === 2) l.moveTo(0,0).arc(0,0,rad*0.7,angle-spread*0.6,angle+spread*0.6).lineTo(0,0).fill({color:0xFFAA00, alpha:0.4*f});
          if (i === 3) l.arc(0,0,rad*0.96,angle-spread,angle+spread).stroke({color:0xFFEEAA, width:5, alpha:0.7*f});
        });
        
        // Ember sparks from wave
        if (this.frameCount % 2 === 0) {
           const p = this.acquire(this.particlePool);
           if (p) {
              const pa = angle-spread + Math.random()*spread*2;
              const pr = rad * 0.9;
              let px = bx + Math.cos(pa)*pr, py = by + Math.sin(pa)*pr;
              this.addEffect({ type:'iw_p', life:0.4, maxLife:0.4, update:(pdt,pel)=> { px+=Math.cos(pa)*50*pdt; py+=Math.sin(pa)*50*pdt; p.clear().circle(px,py,3*(1-pel/0.4)).fill({color:0xFF6600}); }, cleanup:()=>this.free(p)});
           }
        }
      },
      cleanup: () => layers.forEach(l => { if (l) this.free(l); })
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
      type:'shock', life, maxLife: life,
      update: (dt, el) => { bolt.clear(); this.drawJaggedBolt(bolt, s, d, 6, 12, 0x88CCFF, 0.8); },
      cleanup: () => { this.free(bolt); this.flashScreen(0.08); }
    });
  }

  // --- 5. Lightning Strike ---
  private lightningStrike(targetPos: [number, number]) {
    const d = this.t2p(targetPos[0], targetPos[1]);
    const bolt = this.acquire(this.boltPool);
    if (!bolt) return;
    bolt.blendMode = 'add';
    this.addEffect({
      type:'ls', life:0.15, maxLife:0.15,
      update: (dt, el) => {
        bolt.clear(); const top = {x:d.x+(Math.random()-0.5)*40, y:d.y-CELL*10};
        this.drawJaggedBolt(bolt, top, d, 8, 10, 0x9966FF, 0.7);
        this.drawJaggedBolt(bolt, {x:top.x+10, y:top.y}, d, 8, 4, 0xFFFFFF, 1.0);
      },
      cleanup: () => { this.free(bolt); this.flashScreen(0.15); this.scorchDecal(d.x, d.y, 16); }
    });
  }

  // --- 6. Tempest ---
  private tempestZone(pos: [number, number], duration: number) {
    const p = this.t2p(pos[0], pos[1]);
    const border = this.acquire(this.ringPool);
    if (!border) return;
    border.blendMode = 'add';
    this.addEffect({
      type: 'tempest', life: duration, maxLife: duration,
      update: (dt, el) => {
        const spread = CELL * 4; border.clear();
        for(let i=0; i<12; i++) { const a = (i/12)*Math.PI*2 + el; border.arc(p.x, p.y, spread, a, a + 0.3).stroke({color: 0x88CCFF, width: 3}); }
      },
      cleanup: () => this.free(border)
    });
  }

  private tempestTriggerStrike(target: PIXI.Sprite) {
    const tx = target.x, ty = target.y, bolt = this.acquire(this.boltPool);
    if (!bolt) return;
    bolt.blendMode = 'add';
    this.addEffect({
      type:'t_strike', life:0.2, maxLife:0.2,
      update: (dt, el) => {
        bolt.clear(); const top={x:tx+(Math.random()-0.5)*40, y:ty-CELL*10};
        this.drawJaggedBolt(bolt, top, {x:tx, y:ty}, 8, 10, 0x88CCFF, 0.7);
      },
      cleanup: () => this.free(bolt)
    });
  }

  // --- 7. Shadow Strike ---
  private shadowStrike(botPos: {x: number, y: number}, destPos: [number, number], target?: any) {
    const d = this.t2p(destPos[0], destPos[1]);
    // Poof at start
    this.poof(botPos.x, botPos.y, 0x330066);
    // Poof at destination
    this.poof(d.x, d.y, 0x330066);
  }

  private poof(x: number, y: number, color: number) {
    for(let i=0; i<8; i++) {
       const p = this.acquire(this.particlePool);
       if (!p) break;
       const a = Math.random()*Math.PI*2, s = 30+Math.random()*40;
       let px = x, py = y;
       this.addEffect({ type:'poof', life:0.3, maxLife:0.3, update:(dt,el)=>{ px+=Math.cos(a)*s*dt; py+=Math.sin(a)*s*dt; p.clear().circle(px, py, 4*(1-el/0.3)).fill({color, alpha:1-el/0.3}); }, cleanup:()=>this.free(p)});
    }
  }

  // --- 8. Dash ---
  private dash(start:[number,number], end:[number,number], bot: PIXI.Sprite) {
    const s = this.t2p(start[0], start[1]), e = this.t2p(end[0], end[1]);
    for(let i=0; i<5; i++) {
       const ghost = this.acquire(this.wispPool);
       if (!ghost) break;
       const t = i/5;
       const gx = s.x + (e.x-s.x)*t, gy = s.y + (e.y-s.y)*t;
       this.addEffect({ type:'dash_g', life:0.2, maxLife:0.2, update:(dt,el)=> { ghost.clear().circle(gx, gy, 15).fill({color:0xFFFFFF, alpha:0.3*(1-el/0.2)}); }, cleanup:()=>this.free(ghost)});
    }
  }

  // --- 9. Stone Skin ---
  private stoneSkin(bot: PIXI.Sprite, duration: number) {
    const ring = this.acquire(this.ringPool);
    if (!ring) return;
    this.addEffect({
      type:'stone', life:duration, maxLife:duration,
      update:(dt,el)=> {
        if (!bot.parent) return;
        ring.clear().circle(bot.x, bot.y, CELL*0.6).stroke({color:0x886644, width:4, alpha:0.5});
      },
      cleanup:()=>this.free(ring)
    });
  }

  // --- 10. Barrier Wall ---
  private barrierWall(botSprite: PIXI.Sprite, positions: [number, number][], duration: number) {
    const arc = this.acquire(this.arcPool);
    if (!arc) return;
    const cx = positions.reduce((s, p) => s + p[0], 0) / positions.length * CELL + CELL/2;
    const cy = positions.reduce((s, p) => s + p[1], 0) / positions.length * CELL + CELL/2;
    this.addEffect({
      type: 'barrier', life: duration, maxLife: duration,
      update: (dt, el) => {
        if (!botSprite.parent) return;
        const angle = Math.atan2(cy - botSprite.y, cx - botSprite.x), spread = Math.PI/2.2, r = CELL*1.5;
        arc.x = botSprite.x; arc.y = botSprite.y;
        arc.clear();
        arc.arc(0, 0, r, angle-spread, angle+spread).stroke({color:0x4499FF, width:4, alpha:0.8});
        arc.moveTo(0, 0).arc(0, 0, r, angle-spread, angle+spread).lineTo(0, 0).fill({color:0x0044FF, alpha:0.1});
      },
      cleanup: () => this.free(arc)
    });
  }

  // --- 11-16: Elemental/Arcane ---
  private rockSlide(p:[number,number]) { const d=this.t2p(p[0],p[1]); this.poof(d.x, d.y, 0x554433); }
  private earthQuake(p:[number,number]) { const d=this.t2p(p[0],p[1]); this.poof(d.x, d.y, 0x443322); }
  private waterPulse(p:[number,number]) { const d=this.t2p(p[0],p[1]); this.poof(d.x, d.y, 0x00AAFF); }
  private frostNova(p:[number,number]) { const d=this.t2p(p[0],p[1]); this.poof(d.x, d.y, 0xAAEEFF); }
  private magicMissile(s:[number,number], d:[number,number]) { const sp=this.t2p(s[0],s[1]), dp=this.t2p(d[0],d[1]); this.poof(dp.x, dp.y, 0xAA44FF); }
  private arcaneBlast(p:[number,number]) { const d=this.t2p(p[0],p[1]); this.poof(d.x, d.y, 0xCC44FF); }

  // --- 17. Meditation ---
  private meditation(bot: PIXI.Sprite, duration: number) {
    const ring = this.acquire(this.ringPool);
    if (!ring) return;
    this.addEffect({ type:'med', life:duration, maxLife:duration, update:()=> { if(bot.parent) ring.clear().circle(bot.x, bot.y, 25).stroke({color:0x00FF88, width:2}); }, cleanup:()=>this.free(ring)});
  }

  // --- 18. Life Sap ---
  private lifeSapBeam(s: PIXI.Sprite, t: PIXI.Sprite) {
    const bolt = this.acquire(this.boltPool);
    if (!bolt) return;
    this.addEffect({ type:'sap', life:0.5, maxLife:0.5, update:()=> { if(s.parent && t.parent) { bolt.clear().moveTo(s.x, s.y).lineTo(t.x, t.y).stroke({color:0xFF0044, width:3}); } }, cleanup:()=>this.free(bolt)});
  }

  // --- Helpers ---
  private scorchDecal(x: number, y: number, rad: number) {
     const s = this.acquire(this.decalPool);
     if (s) { s.clear().circle(x, y, rad).fill({color: 0x000000, alpha: 0.4}); this.addDecal(s); }
  }

  private flashScreen(alpha: number) {
    this.screenFlashGfx.visible = true;
    this.screenFlashGfx.alpha = alpha;
    this.screenFlashGfx.clear().rect(0, 0, 2000, 2000).fill({color: 0xFFFFFF});
  }

  private drawJaggedBolt(gfx: PIXI.Graphics, from: { x: number, y: number }, to: { x: number, y: number }, segments: number, spread: number, color: number, alpha: number) {
    const dx = to.x - from.x, dy = to.y - from.y, dist = Math.hypot(dx, dy), ang = Math.atan2(dy, dx), step = dist / segments;
    gfx.moveTo(from.x, from.y);
    for (let i = 1; i < segments; i++) {
      const tx = from.x + Math.cos(ang)*step*i + Math.cos(ang + Math.PI/2)*(Math.random()-0.5)*spread*2;
      const ty = from.y + Math.sin(ang)*step*i + Math.sin(ang + Math.PI/2)*(Math.random()-0.5)*spread*2;
      gfx.lineTo(tx, ty);
    }
    gfx.lineTo(to.x, to.y);
    gfx.stroke({ color, width: 2, alpha });
  }

  public destroy() {
    [this.particlePool, this.boltPool, this.ringPool, this.decalPool, this.wispPool, this.arcPool].forEach(pool => pool.forEach(g => g.destroy()));
    this.screenFlashGfx.destroy();
  }
}
