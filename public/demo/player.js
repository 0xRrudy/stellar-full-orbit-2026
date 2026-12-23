const video = document.querySelector("video");
const notice = document.querySelector("#notice");
const chapters = [...document.querySelectorAll("nav a")];
const starts = chapters.map((link) => Number(link.hash.slice(3)));
const captions = document.querySelector("#captions");
const tracks = video.textTracks;
if (tracks.length === 2) {
  const sync = () => {
    captions.value =
      Array.from(tracks).find((t) => t.mode === "showing")?.language ?? "";
  };
  captions.addEventListener("change", () => {
    for (const track of Array.from(tracks)) {
      track.mode = track.language === captions.value ? "showing" : "disabled";
    }
  });
  tracks.addEventListener("change", sync);
  sync();
  document.querySelector("#languages").hidden = false;
}

// Browsers may discard a seek made before they know the duration.
// Keep only the last requested chapter if the first load is slow.
let pending = null;
video.addEventListener("loadedmetadata", () => {
  if (pending !== null) {
    video.currentTime = pending;
    pending = null;
  }
});
function markChapter() {
  const active = starts.findLastIndex(
    (time) => time <= video.currentTime + 0.02,
  );
  chapters.forEach((link, index) => {
    if (index === active) link.setAttribute("aria-current", "time");
    else link.removeAttribute("aria-current");
  });
}
function message(text) {
  notice.textContent = text;
  notice.hidden = !text;
}
function unavailable() {
  message(
    "Video unavailable in this browser. Download the MP4 or read the transcript below.",
  );
}
video.addEventListener("error", unavailable);
video.addEventListener("playing", () => message(""));
video.addEventListener("timeupdate", markChapter);
video.addEventListener("seeked", markChapter);
if (video.error) unavailable();
markChapter();

chapters.forEach((link, index) => {
  link.addEventListener("click", (event) => {
    if (
      event.ctrlKey ||
      event.metaKey ||
      event.shiftKey ||
      event.altKey ||
      video.error
    )
      return;
    event.preventDefault();
    if (video.readyState === video.HAVE_NOTHING) pending = starts[index];
    else video.currentTime = starts[index];
    video.play().catch((error) => {
      if (error.name === "AbortError") return;
      if (video.error) unavailable();
      else message("Use the play button on the video to continue.");
    });
    if (video.getBoundingClientRect().top < 0)
      video.scrollIntoView({ block: "nearest" });
  });
});
