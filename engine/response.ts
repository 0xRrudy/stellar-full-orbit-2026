// Bound the decoded body even when a server omits Content-Length or
// returns compressed data. Cancel a rejected response without reading on.
export async function readBytes(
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
