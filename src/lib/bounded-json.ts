/** Bound the bytes read even for requests without a Content-Length header. */
export async function boundedJson(
  request: Request,
  limit: number,
): Promise<unknown> {
  if (!request.body || Number(request.headers.get("content-length")) > limit)
    return null;
  const reader = request.body.getReader();
  const bytes = new Uint8Array(limit);
  let count = 0;
  try {
    while (true) {
      const chunk = await reader.read();
      if (chunk.done) break;
      if (count + chunk.value.byteLength > limit) {
        void reader.cancel().catch(() => {});
        return null;
      }
      bytes.set(chunk.value, count);
      count += chunk.value.byteLength;
    }
    return JSON.parse(
      new TextDecoder("utf-8", { fatal: true }).decode(
        bytes.subarray(0, count),
      ),
    );
  } catch {
    return null;
  } finally {
    reader.releaseLock();
  }
}
