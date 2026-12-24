/** Recheck every delivered frame and close idle streams when their session expires.
 * This wraps all authenticated SSE responses, including future resource streams. */
export function guardSessionStream(response: Response, valid: () => boolean, observe: (close: () => void) => (() => void) | undefined): Response {
  const reader = response.body!.getReader();
  let closed = false;
  let stop: (() => void) | undefined;
  const body = new ReadableStream<Uint8Array>({
    start(controller) {
      stop = observe(() => {
        if (closed) return;
        closed = true;
        stop?.();
        controller.close();
        void reader.cancel().catch(() => {});
      });
    },
    async pull(controller) {
      try {
        if (!valid()) {
          closed = true; stop?.(); controller.close();
          await reader.cancel(); return;
        }
        const result = await reader.read();
        if (closed) return;
        if (result.done || !valid()) {
          closed = true; stop?.(); controller.close();
          await reader.cancel(); return;
        }
        controller.enqueue(result.value);
      } catch (error) {
        if (!closed) { closed = true; stop?.(); controller.error(error); }
        await reader.cancel().catch(() => {});
      }
    },
    async cancel(reason) {
      closed = true; stop?.();
      await reader.cancel(reason);
    },
  }, { highWaterMark: 0 });
  return new Response(body, { status: response.status, statusText: response.statusText, headers: response.headers });
}
