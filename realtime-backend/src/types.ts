import { z } from 'zod';

export const RealtimeEventSchema = z.object({
  event: z.enum([
    'competition:update',
    'tournament:update',
    'tournament:live:start',
    'tournament:live:finish',
    'character:occupancy:update',
  ]),
  tournamentId: z.string().optional(),
  userId: z.string().optional(),
  data: z.unknown().optional(),
  version: z.number().int().positive().optional(),
  emittedAt: z.number().int().positive().optional(),
});

export type RealtimeEvent = z.infer<typeof RealtimeEventSchema>;

export interface JwtPayload {
  user_id: string;
}

export interface SocketUserContext {
  userId: string;
  isAdmin: boolean;
}
