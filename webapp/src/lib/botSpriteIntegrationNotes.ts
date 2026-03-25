/*
Audit summary before integration:
1) Pixi app init: src/components/GameRenderer.tsx creates Application in setup().
2) Active bots container: per-frame array frame.bots (GameFrame.bots), visual state in stateRef.botGfx map.
3) Bot fields in renderer data: id, x, y, health, shieldHp, alive, color (+ optional buffs/skills).
4) Placeholder rendering previously used drawPixelBot(Graphics) as fallback path.
5) Game loop: app.ticker.add updates frameIndex and renderFrame interpolation.
6) Elimination handling: dead bots were hidden via ent.container.visible=false and trail.clear().
*/
export {};
