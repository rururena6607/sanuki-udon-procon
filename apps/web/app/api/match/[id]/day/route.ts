import { NextResponse, type NextRequest } from 'next/server';
import type { DaySubmission } from '@udon/engine';
import { RequestError } from '@udon/server/lib';
import { loadMatch, persistSubmission } from '../../../../../lib/store';
import { errorResponse } from '../../../../../lib/apiError';

export const dynamic = 'force-dynamic';

/** GET /api/match/:id/day?token= — 当日開始情報（自チーム）。 */
export async function GET(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  try {
    const { id } = await params;
    const token = req.nextUrl.searchParams.get('token') ?? '';
    const loaded = await loadMatch(id);
    if (!loaded) throw new RequestError('試合が見つかりません', 404);
    return NextResponse.json(loaded.session.getDayInfo(token));
  } catch (err) {
    return errorResponse(err);
  }
}

/** POST /api/match/:id/day — 当日回答提出。body: { token, submission, responseTimeMs? } */
export async function POST(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  try {
    const { id } = await params;
    const body = (await req.json().catch(() => null)) as
      | { token?: string; submission?: DaySubmission; responseTimeMs?: number }
      | null;
    const token = body?.token ?? '';
    const rt = typeof body?.responseTimeMs === 'number' ? body.responseTimeMs : 0;
    const loaded = await loadMatch(id);
    if (!loaded) throw new RequestError('試合が見つかりません', 404);

    // 検証込みで提出（不正は例外）。成功したらログへ追記。
    const { result, valid } = loaded.session.submit(token, body?.submission, rt);
    await persistSubmission(id, { token, submission: body!.submission!, responseTimeMs: rt });
    return NextResponse.json({ result, valid });
  } catch (err) {
    return errorResponse(err);
  }
}
