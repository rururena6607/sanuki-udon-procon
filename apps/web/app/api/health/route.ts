import { NextResponse } from 'next/server';
import { isPersistent } from '../../../lib/store';

export const dynamic = 'force-dynamic';

export function GET() {
  return NextResponse.json({ ok: true, persistent: isPersistent() });
}
