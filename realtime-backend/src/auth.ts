import { jwtVerify } from 'jose';
import type { JwtPayload } from './types.js';

export function extractBearerToken(input: string | undefined | null): string | null {
  if (!input || !input.startsWith('Bearer ')) return null;
  return input.slice(7);
}

export async function verifyJwt(token: string, secret: string): Promise<JwtPayload | null> {
  try {
    const key = new TextEncoder().encode(secret);
    const { payload } = await jwtVerify(token, key);
    if (!payload.user_id || typeof payload.user_id !== 'string') return null;
    return { user_id: payload.user_id };
  } catch {
    return null;
  }
}
