import { NextResponse, type NextRequest } from 'next/server';
import { RequestError } from '@udon/server/lib';
import { loadMatch } from '../../../../../lib/store';
import { errorResponse } from '../../../../../lib/apiError';

export const dynamic = 'force-dynamic';

/** GET /api/match/:id/config?token= — マップ構成。 */
export async function GET(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  try {
    const { id } = await params;
    const token = req.nextUrl.searchParams.get('token') ?? '';
    const loaded = await loadMatch(id);
    if (!loaded) throw new RequestError('試合が見つかりません', 404);
    return NextResponse.json(loaded.session.getConfig(token));
  } catch (err) {
    return errorResponse(err);
  }
}
