import { useLayoutEffect, useRef, useState, type ChangeEvent } from "react";
import { decodeInput } from "../engine/input";

// An older file can finish after a newer selection, a reset or a tab switch.
// Only the active read may replace the displayed review or its error message.
export function useFileImport(
  limit: number,
  limitMessage: string,
  apply: (text: string, file: File, index: number) => void,
  fail: (message: string, index: number) => void,
) {
  const version = useRef(0);
  const [pendingIndex, setPending] = useState<number | null>(null);
  const cancel = () => {
    version.current++;
    setPending(null);
  };
  useLayoutEffect(() => {
    setPending(null);
    return () => {
      version.current++;
    };
  }, []);
  async function open(event: ChangeEvent<HTMLInputElement>, index = 0) {
    const file = event.target.files?.[0];
    event.target.value = "";
    if (!file) return;
    const id = ++version.current;
    setPending(index);
    try {
      if (file.size > limit) throw Error(limitMessage);
      const bytes = await file.arrayBuffer();
      if (version.current !== id) return;
      const text = decodeInput(
        new Uint8Array(bytes),
        "Save the file as UTF-8 and try again",
      );
      if (version.current === id) apply(text, file, index);
    } catch (err) {
      if (version.current === id)
        fail(
          err instanceof Error && !(err instanceof DOMException)
            ? err.message
            : "Cannot read file",
          index,
        );
    } finally {
      if (version.current === id) setPending(null);
    }
  }
  return { open, cancel, loading: pendingIndex !== null, pendingIndex };
}
