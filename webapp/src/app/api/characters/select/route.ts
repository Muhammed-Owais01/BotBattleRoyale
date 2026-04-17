import { NextResponse } from 'next/server';
import { getDb } from '@/lib/db';
import { verifyToken, getTokenFromHeaders } from '@/lib/auth';
import { UserDoc } from '@/lib/models';
import { ObjectId } from 'mongodb';
import { publishRealtimeEvent } from '@/lib/realtime-publisher';

export async function POST(req: Request) {
  try {
    const token = getTokenFromHeaders(req.headers);
    if (!token) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
    const payload = await verifyToken(token);
    if (!payload) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });

    const { sprite } = await req.json();
    if (!sprite) return NextResponse.json({ error: 'Sprite required' }, { status: 400 });

    const db = await getDb();
    const userId = new ObjectId(payload.user_id);

    const currentUser = await db.collection<UserDoc>('users').findOne({ _id: userId });
    if (!currentUser) {
      return NextResponse.json({ error: 'User not found' }, { status: 404 });
    }

    const previousSprite = currentUser.selected_sprite;

    // 1. Check if another user already owns this sprite
    const existingOwner = await db.collection<UserDoc>('users').findOne({
      selected_sprite: sprite,
      _id: { $ne: userId }
    });

    if (existingOwner) {
      return NextResponse.json({ error: 'Character already taken by ' + existingOwner.username }, { status: 409 });
    }

    // 2. Update user sprite
    const user = await db.collection<UserDoc>('users').findOneAndUpdate(
      { _id: userId },
      { $set: { selected_sprite: sprite } },
      { returnDocument: 'after' }
    );

    if (!user) {
      return NextResponse.json({ error: 'User not found' }, { status: 404 });
    }

    // 3. Double-check in case another request raced this update
    const conflict = await db.collection<UserDoc>('users').findOne({
      selected_sprite: sprite,
      _id: { $ne: userId }
    });

    if (conflict) {
      // Rollback to previous sprite if another user snagged it.
      if (previousSprite) {
        await db.collection<UserDoc>('users').updateOne(
          { _id: userId },
          { $set: { selected_sprite: previousSprite } }
        );
      } else {
        await db.collection<UserDoc>('users').updateOne(
          { _id: userId },
          { $unset: { selected_sprite: "" } }
        );
      }
      return NextResponse.json({ error: 'Character already taken by ' + conflict.username }, { status: 409 });
    }

    await publishRealtimeEvent({
      event: 'character:occupancy:update',
      data: {
        user_id: payload.user_id,
        username: user.username,
        selected_sprite: user.selected_sprite,
      },
    });

    return NextResponse.json({ user });
  } catch (error: any) {
    return NextResponse.json({ error: error.message }, { status: 500 });
  }
}
