import { NextResponse, type NextRequest } from 'next/server';
import { generateSelfPlay } from '../../../lib/selfplay';
import { errorResponse } from '../../../lib/apiError';

export const dynamic = 'force-dynamic';

/** GET /api/replay?seed=&teams=&days=&agentCount=&spotCount=&radius= — 自己対戦リプレイを生成。 */
export function GET(req: NextRequest) {
  try {
    const p = req.nextUrl.searchParams;
    const num = (k: string) => (p.has(k) ? Number(p.get(k)) : undefined);
    const replay = generateSelfPlay({
      seed: num('seed'),
      teams: num('teams'),
      days: num('days'),
      agentCount: num('agentCount'),
      spotCount: num('spotCount'),
      radius: num('radius'),
      seriesCount: num('seriesCount'),
    });
    return NextResponse.json(replay);
  } catch (err) {
    return errorResponse(err);
  }
}
