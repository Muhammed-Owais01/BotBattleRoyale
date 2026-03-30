import { NextResponse } from 'next/server';
import { readdirSync } from 'fs';
import { join } from 'path';
import { getDb } from '@/lib/db';
import { verifyToken, getTokenFromHeaders } from '@/lib/auth';
import { UserDoc } from '@/lib/models';

export const dynamic = 'force-dynamic';

export async function GET(req: Request) {
  try {
    const token = getTokenFromHeaders(req.headers);
    if (!token || !(await verifyToken(token))) {
      return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
    }

    // 1. Scan sprites directory
    const spritesDir = join(process.cwd(), 'public', 'sprites', 'bot-faces');
    const files = readdirSync(spritesDir).filter(f => f.endsWith('.png'));

    // 2. Group characters
    // Variants are strictly _blue.png, _dark.png, _gold.png
    const variantsList = ['_blue', '_dark', '_gold'];
    
    // Step 1: Identify all base characters (those that don't end with variants)
    const bases = new Set<string>();
    files.forEach(file => {
      const name = file.replace('.png', '');
      const isVariant = variantsList.some(v => name.endsWith(v));
      if (!isVariant) {
        bases.add(name);
      }
    });

    // Step 2: Group variants with bases
    const characters: Record<string, { base: string, variants: string[] }> = {};
    
    // Pre-populate with bases
    bases.forEach(baseName => {
      characters[baseName] = { base: `${baseName}.png`, variants: [] };
    });

    // Assign variants
    files.forEach(file => {
      const name = file.replace('.png', '');
      const variantSuffix = variantsList.find(v => name.endsWith(v));
      
      if (variantSuffix) {
        const baseName = name.slice(0, -variantSuffix.length);
        if (characters[baseName]) {
          characters[baseName].variants.push(file);
        } else {
            // If base file doesn't exist, treat this as its own base? 
            // The user says "no color variants other than default, blue, dark, gold"
            // So if baseName doesn't exist, we probably missed it or it's named differently.
            // Let's just create a new group for it if it's orphaned.
            characters[name] = { base: file, variants: [] };
        }
      }
    });

    // 3. Get taken characters from DB
    const db = await getDb();
    const users = await db.collection<UserDoc>('users').find({
      selected_sprite: { $exists: true, $type: 'string' }
    }).toArray();

    const takenSprites: Record<string, string> = {}; // sprite -> username
    users.forEach(u => {
      if (u.selected_sprite) {
        takenSprites[u.selected_sprite] = u.username;
      }
    });

    // 4. Format response
    const result = Object.entries(characters).map(([name, data]) => {
      const allSprites = [data.base, ...data.variants];
      
      // Detail for each specific sprite (color)
      const variantDetails = allSprites.map(s => ({
          sprite: s,
          isTaken: !!takenSprites[s],
          takenBy: takenSprites[s] || null,
          // Extract color name from filename
          color: variantsList.find(v => s.replace('.png', '').endsWith(v))?.replace('_', '') || 'default'
      }));

      return {
        name,
        baseSprite: data.base,
        variantDetails,
      };
    });

    return NextResponse.json({ characters: result });
  } catch (error: any) {
    return NextResponse.json({ error: error.message }, { status: 500 });
  }
}
