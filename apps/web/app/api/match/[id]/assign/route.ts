import { NextResponse, type NextRequest } from 'next/server';
import type { AgentAssignment } from '@udon/engine';
import { RequestError } from '@udon/server/lib';
import { loadMatch, persistAssignment } from '../../../../../lib/store';
import { errorResponse } from '../../../../../lib/apiError';

export const dynamic = 'force-dynamic';

/** POST /api/match/:id/assign — タイプ指定。body: { token, assignments } */
export async function POST(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  try {
    const { id } = await params;
    const body = (await req.json().catch(() => null)) as
      | { token?: string; assignments?: AgentAssignment[] }
      | null;
    const token = body?.token ?? '';
    const loaded = await loadMatch(id);
    if (!loaded) throw new RequestError('試合が見つかりません', 404);

    // session 側で検証（不正なら例外）。
    loaded.session.assign(token, body?.assignments ?? []);

    const teamId = loaded.meta.teams.find((t) => t.token === token)?.teamId;
    if (!teamId) throw new RequestError('無効な token です', 401);
    await persistAssignment(id, teamId, body!.assignments!);
    return NextResponse.json({ ok: true });
  } catch (err) {
    return errorResponse(err);
  }
}
