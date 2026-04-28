import { NextResponse } from 'next/server';
import { findUserById, getActiveSubmissions, getActiveSubmissionsPage, getSubmissions, getSubmissionsPage, submissionToDict } from '@/lib/models';
import { verifyToken, getTokenFromHeaders } from '@/lib/auth';

export async function GET(req: Request) {
  const token = getTokenFromHeaders(req.headers);
  if (!token) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  const payload = await verifyToken(token);
  if (!payload) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  const user = await findUserById(payload.user_id);
  if (!user?.is_admin) return NextResponse.json({ error: 'Admin required' }, { status: 403 });

  const url = new URL(req.url);
  const pageParam = url.searchParams.get('page');
  const limitParam = url.searchParams.get('limit');
  const roundParam = url.searchParams.get('round');
  const includeInactive = url.searchParams.get('include_inactive') === '1';
  const tournamentId = url.searchParams.get('tournament_id') ?? undefined;
  const hasPagination = pageParam !== null || limitParam !== null;

  const roundNumber = roundParam != null && roundParam !== ''
    ? Number.parseInt(roundParam, 10)
    : undefined;
  const roundFilter = Number.isFinite(roundNumber) ? roundNumber : undefined;

  if (hasPagination && (includeInactive || roundFilter !== undefined || tournamentId)) {
    const parsedPage = Number.parseInt(pageParam ?? '1', 10);
    const parsedLimit = Number.parseInt(limitParam ?? '25', 10);
    const page = Number.isFinite(parsedPage) && parsedPage > 0 ? parsedPage : 1;
    const limit = Number.isFinite(parsedLimit) && parsedLimit > 0 ? parsedLimit : 25;

    const paged = await getSubmissionsPage(page, limit, {
      includeInactive,
      roundNumber: roundFilter,
      tournamentId,
    });
    const dicts = await Promise.all(paged.submissions.map(submissionToDict));
    return NextResponse.json({
      submissions: dicts,
      pagination: {
        page: paged.page,
        limit: paged.limit,
        total: paged.total,
        total_pages: paged.totalPages,
      },
    });
  }

  if (hasPagination) {
    const parsedPage = Number.parseInt(pageParam ?? '1', 10);
    const parsedLimit = Number.parseInt(limitParam ?? '25', 10);
    const page = Number.isFinite(parsedPage) && parsedPage > 0 ? parsedPage : 1;
    const limit = Number.isFinite(parsedLimit) && parsedLimit > 0 ? parsedLimit : 25;

    const paged = await getActiveSubmissionsPage(page, limit);
    const dicts = await Promise.all(paged.submissions.map(submissionToDict));
    return NextResponse.json({
      submissions: dicts,
      pagination: {
        page: paged.page,
        limit: paged.limit,
        total: paged.total,
        total_pages: paged.totalPages,
      },
    });
  }

  if (includeInactive || roundFilter !== undefined || tournamentId) {
    const submissions = await getSubmissions({
      includeInactive,
      roundNumber: roundFilter,
      tournamentId,
    });
    const dicts = await Promise.all(submissions.map(submissionToDict));
    return NextResponse.json({ submissions: dicts });
  }

  const submissions = await getActiveSubmissions();
  const dicts = await Promise.all(submissions.map(submissionToDict));
  return NextResponse.json({ submissions: dicts });
}
