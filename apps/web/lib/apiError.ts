/** API ルートのエラー整形。engine/server の例外を HTTP レスポンスへ写像する。 */
import { NextResponse } from 'next/server';
import { SubmissionError, RequestError } from '@udon/server/lib';

export function errorResponse(err: unknown): NextResponse {
  if (err instanceof SubmissionError) {
    // フォーマット不正・過大: 400 valid:false
    return NextResponse.json({ valid: false, error: err.message }, { status: 400 });
  }
  if (err instanceof RequestError) {
    return NextResponse.json({ error: err.message }, { status: err.status });
  }
  const message = err instanceof Error ? err.message : String(err);
  return NextResponse.json({ error: message }, { status: 500 });
}
