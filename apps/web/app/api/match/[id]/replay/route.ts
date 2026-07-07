import { NextResponse } from 'next/server';
import { RequestError } from '@udon/server/lib';
import { loadMatch } from '../../../../../lib/store';
import { errorResponse } from '../../../../../lib/apiError';

export const dynamic = 'force-dynamic';

/** GET /api/match/:id/replay — フルリプレイ（CONTRACT §4）。 */
export async function GET(_req: Request, { params }: { params: Promise<{ id: string }> }) {
  try {
    const { id } = await params;
    const loaded = await loadMatch(id);
    if (!loaded) throw new RequestError('試合が見つかりません', 404);
    return NextResponse.json(loaded.session.replay());
  } catch (err) {
    return errorResponse(err);
  }
}
