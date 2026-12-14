import { bearer } from '@/lib/survey-http';
import { ownerDraft } from '@/lib/survey-store';
import { surveyChanges, localStream } from '@/lib/survey-notify';
import { liveDemo, visitorFor } from '@/lib/survey-visitor';

export const dynamic = 'force-dynamic';

export async function GET(request: Request) {
  if (!localStream()) return new Response(null, { status: 404 });
  const visitor = visitorFor(request);
  if (liveDemo() && !visitor) return new Response(null, { status: 401 });
  const draft = await ownerDraft(bearer(request), false, visitor).catch(() => null);
  if (!draft) return new Response(null, { status: 401 });
  let release = () => {};
  const stream = new ReadableStream({
    start(controller) {
      const update = () => controller.enqueue(new Uint8Array([1]));
      const close = () => { release(); controller.close(); };
      const timeout = setTimeout(close, 600_000);
      release = () => {
        clearTimeout(timeout);
        surveyChanges.off(draft, update);
        request.signal.removeEventListener('abort', close);
      };
      surveyChanges.on(draft, update);
      request.signal.addEventListener('abort', close, { once: true });
      update();
    },
    cancel() { release(); },
  });
  return new Response(stream, { headers: { 'Content-Type': 'application/octet-stream', 'Cache-Control': 'private, no-store, no-transform' } });
}
