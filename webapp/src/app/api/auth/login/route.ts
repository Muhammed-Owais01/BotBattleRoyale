import { NextResponse } from 'next/server';
import { findUserByUsername, checkUserPassword, userToSafe, ensureAdminUser } from '@/lib/models';
import { createToken } from '@/lib/auth';

let initialized = false;
async function init() { if (!initialized) { await ensureAdminUser(); initialized = true; } }

export async function POST(req: Request) {
  await init();
  try {
    const { username, password } = await req.json();
    if (!username || !password) {
      return NextResponse.json({ error: 'Missing credentials' }, { status: 400 });
    }
    const user = await findUserByUsername(username);
    if (!user || !(await checkUserPassword(user, password))) {
      return NextResponse.json({ error: 'Invalid credentials' }, { status: 401 });
    }
    const token = await createToken(user.id);
    return NextResponse.json({ token, user: userToSafe(user) });
  } catch (e: any) {
    return NextResponse.json({ error: e.message }, { status: 500 });
  }
}
