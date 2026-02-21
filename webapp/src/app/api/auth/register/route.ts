import { NextResponse } from 'next/server';
import { createUser, findUserByUsername, findUserByEmail, userToSafe, ensureAdminUser } from '@/lib/models';
import { createToken } from '@/lib/auth';

// Ensure admin exists on first request
let initialized = false;
async function init() { if (!initialized) { await ensureAdminUser(); initialized = true; } }

export async function POST(req: Request) {
  await init();
  try {
    const { username, email, password } = await req.json();
    if (!username || !email || !password) {
      return NextResponse.json({ error: 'Missing required fields' }, { status: 400 });
    }
    if (await findUserByUsername(username)) {
      return NextResponse.json({ error: 'Username already taken' }, { status: 409 });
    }
    if (await findUserByEmail(email)) {
      return NextResponse.json({ error: 'Email already registered' }, { status: 409 });
    }
    const user = await createUser(username, email, password);
    const token = await createToken(user.id);
    return NextResponse.json({ token, user: userToSafe(user) }, { status: 201 });
  } catch (e: any) {
    return NextResponse.json({ error: e.message }, { status: 500 });
  }
}
