// Keep cancellation active through the last body chunk. A controller works
// on browsers without AbortSignal.any/timeout and lets us free the timer
// and listener as soon as each of the sequential receipt reads finishes.
export async function fetchBytes(
  url: string,
  source: "Recording" | "Horizon",
  maxBytes: number,
  limitError: string,
  signal?: AbortSignal,
) {
  if (signal?.aborted) throw Error("Read cancelled");
  const request = new AbortController();
  const stop = () => request.abort();
  const timer = setTimeout(stop, 15000);
  signal?.addEventListener("abort", stop, { once: true });
  try {
    const response = await fetch(url, {
      credentials: "omit",
      redirect: "error",
      referrerPolicy: "no-referrer",
      cache: source === "Horizon" ? "no-store" : "no-cache",
      signal: request.signal,
    });
    if (!response.ok) {
      await response.body?.cancel().catch(() => {});
      throw Error(source + " HTTP " + response.status);
    }
    const bytes = await readBytes(response, maxBytes, limitError);
    if (request.signal.aborted) throw Error("Read cancelled");
    return bytes;
  } catch (error) {
    if (request.signal.aborted && !signal?.aborted)
      throw Error(source + " request timed out");
    throw error;
  } finally {
    clearTimeout(timer);
    signal?.removeEventListener("abort", stop);
  }
}

// Bound the decoded body even when a server omits Content-Length or
// returns compressed data. Cancel a rejected response without reading on.
async function readBytes(
  response: Response,
  maxBytes: number,
  limitError: string,
) {
  const reader = response.body?.getReader();
  if (!reader) throw Error("Empty response");
  const declared = response.headers.get("content-length");
  const tooLarge = async () => {
    await reader.cancel().catch(() => {});
    throw Error(limitError);
  };
  if (
    !response.headers.has("content-encoding") &&
    declared &&
    Number(declared) > maxBytes
  )
    return tooLarge();
  const bytes = new Uint8Array(maxBytes);
  let offset = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) return bytes.subarray(0, offset);
    if (offset + value.byteLength > maxBytes) return tooLarge();
    bytes.set(value, offset);
    offset += value.byteLength;
  }
}
