import { useLayoutEffect, useRef, useState, type ChangeEvent } from "react";

// An older file can finish after a newer selection, a reset or a tab switch.
// Only the active read may replace the displayed review or its error message.
export function useFileImport(
  limit: number,
  limitMessage: string,
  apply: (text: string, file: File) => void,
  fail: (message: string) => void,
) {
  const version = useRef(0);
  const [loading, setLoading] = useState(false);
  const cancel = () => {
    version.current++;
    setLoading(false);
  };
  useLayoutEffect(() => {
    setLoading(false);
    return () => {
      version.current++;
    };
  }, []);
  async function open(event: ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0];
    event.target.value = "";
    if (!file) return;
    const id = ++version.current;
    setLoading(true);
    try {
      if (file.size > limit) throw Error(limitMessage);
      const bytes = await file.arrayBuffer();
      if (version.current !== id) return;
      let text: string;
      try {
        text = new TextDecoder("utf-8", { fatal: true }).decode(bytes);
      } catch {
        throw Error("Save the file as UTF-8 and try again");
      }
      if (version.current === id) apply(text, file);
    } catch (err) {
      if (version.current === id)
        fail(
          err instanceof Error && !(err instanceof DOMException)
            ? err.message
            : "Cannot read file",
        );
    } finally {
      if (version.current === id) setLoading(false);
    }
  }
  return { open, cancel, loading };
}
