import { runNews } from '../lib/news.js';

// WoW Forever hírek (Wowhead RSS) → NEWS_CHANNEL_ID csatorna.
// Vercel Cron hívja naponta egyszer (vercel.json: 06:00 UTC ≈ 07:00 magyar idő; Hobby csomagon ±59 perc), kézzel is hívható.
// Ugyanazzal a CRON_SECRET-tel védett, mint a napi karbantartás: `Authorization: Bearer <CRON_SECRET>`.
export async function GET(request) {
  if (process.env.CRON_SECRET && request.headers.get('authorization') !== `Bearer ${process.env.CRON_SECRET}`) {
    return new Response('unauthorized', { status: 401 });
  }
  try {
    return Response.json({ ok: true, ...(await runNews()) });
  } catch (e) {
    console.error('[news]', e);
    return Response.json({ ok: false, error: String(e.message || e) }, { status: 502 });
  }
}
