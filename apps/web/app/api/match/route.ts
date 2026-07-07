import { NextResponse, type NextRequest } from 'next/server';
import { generateMap } from '@udon/engine';
import { RequestError, type TeamSpec } from '@udon/server/lib';
import { createMatch } from '../../../lib/store';
import { errorResponse } from '../../../lib/apiError';

export const dynamic = 'force-dynamic';

/** POST /api/match — 試合作成。body: { mapOptions?, teams:[{teamId,token}] } */
export async function POST(req: NextRequest) {
  try {
    const body = (await req.json().catch(() => null)) as
      | { mapOptions?: Record<string, number>; teams?: TeamSpec[] }
      | null;
    if (!body || !Array.isArray(body.teams) || body.teams.length === 0) {
      throw new RequestError('teams が必要です');
    }
    const tokens = new Set<string>();
    for (const t of body.teams) {
      if (!t || typeof t.teamId !== 'string' || typeof t.token !== 'string') {
        throw new RequestError('teams の形式が不正です');
      }
      if (tokens.has(t.token)) throw new RequestError(`token が重複しています: ${t.token}`);
      tokens.add(t.token);
    }
    const config = generateMap({ ...body.mapOptions, teamCount: body.teams.length });
    const matchId = await createMatch(config, body.teams);
    return NextResponse.json({ matchId });
  } catch (err) {
    return errorResponse(err);
  }
}
