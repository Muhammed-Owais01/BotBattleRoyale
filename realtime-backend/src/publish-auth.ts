import crypto from 'crypto';

function safeEq(a: string, b: string): boolean {
  const aBuf = Buffer.from(a, 'utf8');
  const bBuf = Buffer.from(b, 'utf8');
  if (aBuf.length !== bBuf.length) return false;
  return crypto.timingSafeEqual(aBuf, bBuf);
}

export function signPayload(rawBody: string, secret: string): string {
  return crypto.createHmac('sha256', secret).update(rawBody).digest('hex');
}

export function verifySignature(rawBody: string, providedSignature: string | null, secret: string): boolean {
  if (!providedSignature) return false;
  const expected = signPayload(rawBody, secret);
  return safeEq(expected, providedSignature);
}
