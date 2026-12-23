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

// Keep the most recent choice while the duration or the full file loads.
let pending = null;
let loadingFile = false;
const source = video.src;

function play() {
  video.play().catch((error) => {
    if (error.name === "AbortError") return;
    if (video.error) unavailable();
    else message("Use the play button on the video to continue.");
  });
}

// Some static servers return a single, non-seekable 200 response. Only
// buffer the MP4 in this case, when the viewer actually asks to jump.
async function loadSeekableFile() {
  loadingFile = true;
  video.pause();
  // Release the partially buffered request before fetching the same URL.
  video.removeAttribute("src");
  video.load();
  message("Loading the video for chapter playback…");
  try {
    const response = await fetch(source);
    if (!response.ok) throw Error();
    const file = await response.blob();
    video.src = URL.createObjectURL(file);
    play();
  } catch {
    video.src = source;
    pending = null;
    message(
      "Could not jump to that chapter. Play from the start or download the MP4.",
    );
  } finally {
    loadingFile = false;
  }
}
function jump() {
  if (pending === null || loadingFile) return;
  if (video.readyState === video.HAVE_NOTHING) {
    play();
    return;
  }
  const ranges = video.seekable;
  if (
    pending > 0 &&
    video.src === source &&
    (!ranges.length || ranges.end(ranges.length - 1) < pending)
  ) {
    void loadSeekableFile();
    return;
  }
  video.currentTime = pending;
  pending = null;
  play();
}
video.addEventListener("loadedmetadata", jump);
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
    pending = starts[index];
    jump();
    if (video.getBoundingClientRect().top < 0)
      video.scrollIntoView({ block: "nearest" });
  });
});
