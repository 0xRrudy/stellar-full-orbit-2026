"""Check the static video page at a project subpath, without external requests."""
import argparse
import os
from pathlib import Path
from urllib.parse import urlsplit

from playwright.sync_api import expect, sync_playwright

SITE = "https://payout.test/stellar-full-orbit-2026/"


def check(browser, root):
    page = browser.new_page(viewport={"width": 1366, "height": 900})
    errors, fetched = [], []
    ranges = True

    def serve(route):
        url = route.request.url
        if not url.startswith(SITE):
            errors.append(url)
            return route.abort()
        relative = urlsplit(url[len(SITE):]).path
        asset = root / relative
        if asset.is_dir():
            asset = asset / "index.html"
        if not asset.is_file() or not asset.resolve().is_relative_to(root.resolve()):
            errors.append(relative)
            return route.abort()
        fetched.append(asset.name)
        if asset.suffix == ".vtt":
            return route.fulfill(path=asset, content_type="text/vtt")
        # Support media seeking on first play, as on a static Pages deployment.
        if ranges and asset.suffix == ".mp4" and "range" in route.request.headers:
            start, end = route.request.headers["range"].removeprefix("bytes=").split("-")
            size = asset.stat().st_size
            first, last = int(start), min(int(end) if end else size - 1, size - 1)
            return route.fulfill(status=206, content_type="video/mp4", headers={
                "Accept-Ranges": "bytes", "Content-Range": f"bytes {first}-{last}/{size}",
            }, body=asset.read_bytes()[first:last + 1])
        return route.fulfill(path=asset)

    page.route("**/*", serve)
    page.on("pageerror", lambda error: errors.append(str(error)))
    page.set_default_timeout(30000)
    if root == Path("dist"):
        page.goto(SITE + "#review")
        expect(page.locator(".watchdemo")).to_have_attribute("href", "./demo/")
        assert "PayoutDiff.mp4" not in fetched and "poster.jpg" not in fetched
    page.goto(SITE + "demo/")
    expect(page.locator("video")).to_be_visible()
    assert "poster.jpg" in fetched and "PayoutDiff.mp4" not in fetched
    for width in [1366, 1024, 900, 768, 390, 320]:
        page.set_viewport_size({"width": width, "height": 820})
        assert page.evaluate("document.documentElement.scrollWidth") == width
    for link in page.locator("a[href^='../']").all():
        assert link.evaluate("a => a.href").split("#")[0] == SITE
    page.locator("summary").click()
    expect(page.locator("details")).to_contain_text("No wallet required")
    chapters = page.locator("nav a")
    expect(chapters).to_have_count(5)
    for i in [3, 0, 4, 1, 2]:
        chapters.nth(i).click()
        start = float(chapters.nth(i).get_attribute("href").split("=")[1])
        page.wait_for_function("""t => {
            const v = document.querySelector('video');
            return !v.paused && !v.seeking && v.readyState >= 2 &&
                v.currentTime > t && v.currentTime < t + 3;
        }""", arg=start)
        expect(chapters.nth(i)).to_have_attribute("aria-current", "time")
    video = page.locator("video")
    assert video.evaluate("v => v.duration === 88.5 && v.videoWidth === 1920")
    video.evaluate("v => v.pause()")
    captions = page.locator("#captions")
    expect(captions).to_have_value("en")
    for lang in ["ko", "en"]:
        captions.select_option(lang)
        page.wait_for_function("""lang => {
            const v = document.querySelector('video');
            const showing = [...v.textTracks].filter(t => t.mode === 'showing');
            const t = showing[0];
            return showing.length === 1 && t.language === lang && t.cues?.length === 34 &&
                [...t.cues].every(c => c.startTime < c.endTime &&
                    c.endTime <= v.duration && !c.text.includes('�'));
        }""", arg=lang)
    captions.select_option("")
    assert video.evaluate("v => [...v.textTracks].every(t => t.mode === 'disabled')")
    video.evaluate("v => v.textTracks[1].mode='showing'")
    expect(captions).to_have_value("ko")
    assert video.evaluate("v => !v.currentSrc.startsWith('blob:')")
    # A server that ignores Range can report one seekable interval [0, 0].
    # Start from a cold player with Korean subtitles on that server as well.
    ranges = False
    page.reload()
    captions.select_option("ko")
    chapters.nth(3).click()
    page.wait_for_function("""() => {
        const v = document.querySelector("video");
        return !v.paused && !v.seeking && v.currentTime > 52.1 && v.currentTime < 55 &&
            v.textTracks[1].mode === "showing" && v.textTracks[1].activeCues?.length;
    }""")
    expect(chapters.nth(3)).to_have_attribute("aria-current", "time")
    expect(page.locator("#notice")).to_be_hidden()
    if root == Path("dist"):
        page.locator('a[href="../#diff"]').click()
        expect(page.locator(".diffdecision .verdict")).to_have_text("HOLD")
        page.locator(".difffix").click()
        expect(page.locator(".diffdecision .verdict")).to_have_text("PASS")
        page.locator('.casesources a[href="#review/check"]').click()
        page.locator(".savedcheck summary").click()
        expect(page.locator(".savedcheck strong")).to_contain_text("52 transactions")
    assert not errors, errors
    page.close()
    print("Video with and without byte ranges, 5 chapters, 2 caption tracks, transcript and 6 widths passed")


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--built", action="store_true", help="Check the built site and review flow")
    root = Path("dist" if parser.parse_args().built else "public")
    with sync_playwright() as api:
        browser = api.chromium.launch(executable_path=os.getenv("CHROMIUM_PATH"))
        check(browser, root)
        browser.close()
