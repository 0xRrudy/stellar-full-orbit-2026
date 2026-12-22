// A failed replacement keeps the old inputs. The user can explicitly
// resume them without reimporting a file or losing the current selection.
export function ImportNotice({
  loading,
  error,
  cancel,
  resume,
}: {
  loading: boolean;
  error: string;
  cancel: () => void;
  resume: () => void;
}) {
  if (!loading && !error) return null;
  return (
    <div
      role={loading ? "status" : "alert"}
      className={loading ? "importnotice" : "importnotice laberror"}
    >
      <span>{loading ? "Reading selected file…" : error}</span>
      <button className="textbutton" onClick={loading ? cancel : resume}>
        {loading ? "Cancel read" : "Use previous inputs"}
      </button>
    </div>
  );
}
