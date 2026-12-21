"""Optional offline browser checks. Run from the project root after npm run portable."""
import json
import os
from pathlib import Path

from playwright.sync_api import expect, sync_playwright

SIZES = [(1440, 980), (1024, 768), (900, 960), (768, 850), (390, 844), (320, 720)]


def review(browser, html, width, height):
    errors = []
    page = browser.new_page(viewport={"width": width, "height": height}, offline=True)
    page.set_default_timeout(8500)
    page.on("pageerror", lambda error: errors.append(str(error)))
    page.on("requestfailed", lambda request: errors.append(request.url[:100]))
    page.on("request", lambda r: errors.append(r.url[:100]) if r.url.startswith("http") else None)
    page.set_content(html, wait_until="networkidle")
    find = page.locator

    def check_width():
        assert page.evaluate("document.documentElement.scrollWidth") == width
        assert find(".tabs").evaluate("el => el.scrollWidth === el.clientWidth")

    def switch(name):
        find(f'nav a[href="#{name}"]').click()
        expect(find('nav a[aria-current="page"]')).to_have_attribute("href", "#" + name)
        check_width()

    check_width()
    find(".guideopen").click()
    expect(find(".decisioncard h2")).to_have_text("90 DEMO late")
    expect(find(".walkbar.fifo strong")).to_have_text("0")
    expect(find(".walkbar.split strong")).to_have_text("90")
    for ordinal, amount in enumerate(["0", "20", "50", "90", "100", "100"]):
        find(".milestones button").nth(ordinal).click()
        expect(find(".walkbar.split strong")).to_have_text(amount)
        expect(find(".walkbar.fifo strong")).to_have_text("0" if ordinal < 4 else "100")
        expect(find(".decisioncard h2")).to_have_text("90 DEMO late")
    check_width()
    find(".walkbuttons .primary").click()
    for index, amount in enumerate(["90","40","0"]):
        find(".retrychoices button").nth(index).click()
        expect(find(".decisioncard h2")).to_have_text(amount + " DEMO late")
    find('.rolechoices button[aria-label="Block B"]').click()
    find(".retrychoices button").first.click()
    expect(find(".decisioncard h2")).to_have_text("70 DEMO late")
    with page.expect_download() as saved:
        find(".decisioncard button").click()
    assert json.loads(saved.value.path().read_text()) == dict(amounts=["10","20","30","40"],blocked=[2],attempts=4,retries="always")
    check_width()
    find(".walkbuttons .primary").click()
    expect(find(".verify [role=status]")).to_contain_text("No live check")
    expect(find(".proofcard .hlink")).to_have_count(6)
    expect(find(".proofcard .hlink").nth(3)).to_have_attribute("href", "https://horizon-testnet.stellar.org/transactions/d76df1a6b822aeec34e6102627afe0030db9ff920628d94eff86f089a27baf22/effects?limit=200")
    check_width()
    find(".walkbuttons .primary").click()
    expect(find(".receipts tbody tr")).to_have_count(52)
    switch("fifo")
    expect(find(".fixoutcome")).to_contain_text("9/9 pass after")
    find(".fixoutcome button").click()
    expect(find(".fix tbody tr")).to_have_count(9)
    expect(find(".costcard")).to_contain_text("0.0047832")
    find(".costcard .toggle button").last.click()
    expect(find(".costcard")).to_contain_text("0.0069369")
    find(".explain button").click()
    expect(find(".pfresult")).to_contain_text("90 DEMO")
    expect(find(".pfrecipients")).to_contain_text("Not authorized")
    expect(find(".pfproof")).to_contain_text("90 → 0 DEMO")
    find('.pfoptions button:has-text("One retry")').click()
    expect(find(".pfresult")).to_contain_text("40 DEMO")
    expect(find(".pfproof")).to_have_count(0)
    find(".pfbudget select").select_option("5")
    expect(find(".pfresult")).to_contain_text("3 of 3")
    expect(find(".pftip")).to_contain_text("at most 1 extra retry")
    find('.pfcontrols button:has-text("All ready")').click()
    expect(find(".pfstress")).to_contain_text("3 of 4 trials")
    find(".pftrials button").first.click()
    expect(find(".pfalert")).to_contain_text("Simulation only")
    expect(find(".pfresult")).to_contain_text("90 DEMO")
    find(".pfapply").click()
    expect(find(".pfresult")).to_contain_text("0 DEMO")
    expect(find(".pfresult")).to_contain_text("3 of 3")
    with page.expect_download() as export:
        find(".pfdownload").click()
    selected = json.loads(export.value.path().read_text())
    proof = json.loads(Path("fixtures/bench/proof.json").read_text())
    assert selected == proof["spec"]
    find(".pfalert button").click()
    expect(find(".pfresult")).to_contain_text("4 of 4")
    snap = json.loads(Path("public/report.json").read_text())["checks"]["fifo"]
    snap["rows"][1]["status"] = "missing"
    snap["rows"][2]["status"] = "capacity"
    def load_snapshot():
        find(".preflight input[type=file]").set_input_files({
            "name": "preflight.json", "mimeType": "application/json", "buffer": json.dumps(snap).encode()})
    load_snapshot()
    expect(find(".pfrecipients")).to_contain_text("1 of 4 ready")
    expect(find(".pfrecipients")).to_contain_text("Limit too low")
    expect(find(".pfrecipients")).to_contain_text("No trustline")
    snap["rows"][0]["status"] = "fake"
    load_snapshot()
    expect(find(".preflight [role=alert]")).to_contain_text("Previous results retained")
    expect(find(".pfresult")).to_contain_text("40 DEMO")
    check_width()
    switch("policy")
    expect(find(".saved")).to_contain_text("90 DEMO")
    find(".simcontrols select").select_option("1")
    expect(find(".simout .badge")).to_have_text("HOLD")
    expect(find(".saved")).to_contain_text("50 DEMO")
    find(".simcontrols input[type=number]").fill("5")
    expect(find(".simout .badge")).to_have_text("PASS")
    with page.expect_download() as event:
        find(".saveplan").click()
    plan = json.loads(event.value.path().read_text())
    assert plan == dict(amounts=["10","20","30","40"], blocked=[1], attempts=5, retries=1)
    find('.simcontrols button[aria-label="Load 1000 recipients"]').click()
    expect(find(".saved")).to_contain_text("999 DEMO")
    find(".simcontrols input[type=text]").fill("1001")
    expect(find(".sim [role=alert]")).to_contain_text("unique blocked")
    expect(find(".saveplan")).to_be_disabled()
    sim_picker = find(".sim input[type=file]")
    sim_picker.set_input_files({"name": "plan.json", "mimeType": "application/json", "buffer": json.dumps(plan).encode()})
    expect(find(".simcontrols select")).to_have_value("1")
    expect(find(".simcontrols input[type=number]")).to_have_value("5")
    find(".simcontrols input[type=text]").fill("1,2,3,4")
    expect(find(".simout .badge")).to_have_text("NO ELIGIBLE CLAIMS")
    sim_picker.set_input_files("fixtures/second-row.csv")
    expect(find(".csvhint")).to_contain_text("row 1 blocked")
    expect(find(".blockednow")).to_contain_text("Row 1 (A)")
    find(".simcontrols input[type=text]").fill("2")
    find(".simcontrols select").select_option("1")
    expect(find(".blockednow")).to_contain_text("Row 2 (B) · 5 DEMO")
    expect(find(".saved strong").first).to_contain_text("61.25 DEMO")
    expect(find(".saved strong").nth(1)).to_contain_text("21.25 DEMO")
    check_width()
    find(".secondrow").click()
    expect(find(".csvhint")).to_have_count(0)
    expect(find(".saved strong").first).to_contain_text("61.25 DEMO")
    sim_picker.set_input_files("fixtures/payroll.csv")
    expect(find(".saved")).to_contain_text("90 DEMO")
    assert "example.invalid" not in find(".simcontrols textarea").input_value()
    sim_picker.set_input_files("fixtures/bench/run-100.json")
    expect(find(".hostcard").first).to_contain_text("Imported host measurements")
    expect(find(".saved")).to_contain_text("99 DEMO")
    bad = json.loads(Path("fixtures/bench/run-100.json").read_text())
    bad["readings"][0]["order"] = []
    sim_picker.set_input_files({"name": "bad.json", "mimeType": "application/json", "buffer": json.dumps(bad).encode()})
    expect(find(".sim [role=alert]")).to_contain_text("Host and scheduler disagree")
    expect(find(".saved")).to_contain_text("99 DEMO")
    check_width()
    switch("fifo")
    find('button[aria-label="Inspect claim C"]').click()
    expect(find("dialog")).to_contain_text("+30 DEMO")
    page.keyboard.press("Escape")
    find("button.primary").click()
    expect(find("h1")).to_contain_text("All four claims")
    expect(find(".verdict")).to_contain_text("Hold release")
    for name in ["split", "atomic", "healthy", "evidence"]:
        switch(name)
    find(".check button").click()
    expect(find(".check")).to_contain_text("RECHECK")
    find(".check button").click()
    find(".filters select").select_option(label="FIFO")
    find("input[type=search]").fill("call 4")
    expect(find("tbody tr")).to_have_count(1)
    expect(find("tbody tr")).to_contain_text("d76df1a")
    find(".download").click()
    with page.expect_download() as event:
        find('.menu a[download="archive.json"]').click()
    assert event.value.path().read_bytes() == Path("evidence/archive.json").read_bytes()

    switch("lab")
    expect(find("button.labrow")).to_have_count(9)
    find('button.labrow:has-text("Blocked middle")').click()
    expect(find(".labamount")).to_contain_text("70 DEMO")
    for step in ["Repair 1", "Retry"]:
        find(f'button[aria-label="{step}"]').click()
        expect(find(".timeline-label")).to_contain_text(step)
    find(".labamount button").click()
    expect(find(".timeline-label")).to_contain_text("Call 3")
    find('button:has-text("All 16")').click()
    expect(find(".maptiles button")).to_have_count(16)
    for role, amount in [("A", 0), ("B", 70), ("D", 30)]:
        find(f'button[aria-label="Block {role}"]').click()
        expect(find(".mapresult span")).to_have_text(f"{amount} DEMO")
    check_width()
    find('button:has-text("Stellar example")').click()
    with page.expect_download() as example:
        find('button:has-text("Sample CSV")').click()
    assert example.value.path().read_bytes() == Path("fixtures/payroll.csv").read_bytes()
    expect(find(".route")).to_have_count(2)
    expect(find(".route").first).to_contain_text("90 DEMO paid")
    expect(find(".route").last.locator(".bad")).to_have_count(4)
    find('button:has-text("Clear all")').click()
    find('button[aria-label="Block B"]').click()
    expect(find(".dispatchnote")).to_contain_text("attempt 3")
    expect(find(".route").last).to_contain_text("10 DEMO paid")
    check_width()
    find('.dispatch button:has-text("Recovery")').click()
    expect(find(".route").last).to_contain_text("100 DEMO total")
    find('.dispatch button:has-text("Duplicate check")').click()
    expect(find(".route").last).to_contain_text("Already claimed")
    expect(find(".route").last).to_contain_text("+0 DEMO on retry")
    check_width()
    find('button:has-text("Grant rounds")').click()
    expect(find("button.labrow")).to_have_count(3)
    source = Path("fixtures/recordings/queue.json")
    picker = find("input[type=file]")
    picker.set_input_files(source)
    expect(find(".filename")).to_contain_text("queue.json")
    picker.set_input_files("fixtures/policies.json")
    expect(find(".laberror")).to_be_visible()
    expect(find("button.labrow")).to_have_count(9)
    for name in ["Review", "Recording", "Policies"]:
        with page.expect_download() as event:
            find(f'.labcontrol>button:has-text("{name}")').click()
        data = event.value.path().read_text(encoding="utf-8")
        if name == "Review":
            assert "HOLD" in data and "70 (C, D)" in data
        else:
            raw = json.loads(source.read_text(encoding="utf-8"))
            assert json.loads(data) == (raw if name == "Recording" else raw["scenarios"])
    check_width()
    page.close()
    assert not errors, errors
    print(f"Offline interactions passed at {width} × {height}")


def missing_horizon(browser, html):
    """An unavailable external endpoint must leave offline playback usable."""
    page = browser.new_page(offline=True)
    hits = []
    def unavailable(route):
        hits.append(route.request.url)
        route.fulfill(status=503, headers={"Access-Control-Allow-Origin": "*"}, body="")
    page.route("https://horizon-testnet.stellar.org/**", unavailable)
    page.set_content(html, wait_until="networkidle")
    page.locator('nav a[href="#evidence"]').click()
    assert not hits
    page.locator(".verify button").click()
    expect(page.locator(".vstate")).to_contain_text("RECHECK")
    assert hits == ["https://horizon-testnet.stellar.org/"]
    expect(page.locator(".receipts tbody tr")).to_have_count(52)
    page.close()
    print("Unavailable Horizon leaves the saved receipts accessible")


def exercise(browser):
    """Synthetic responses test the exercise logic, without collecting user data."""
    html = Path("docs/pilot.html").read_text(encoding="utf-8")
    for width, correct in [(320, False), (1024, True)]:
        page = browser.new_page(viewport={"width": width, "height": 720}, offline=True)
        errors = []
        page.set_default_timeout(3500)
        page.on("pageerror", lambda error: errors.append(str(error)))
        page.on("request", lambda r: errors.append(r.url[:100]) if r.url.startswith("http") else None)
        page.set_content(html)
        page.locator("#start").click()
        assert page.evaluate("document.documentElement.scrollWidth") == width
        for key, value in [
            ("decision", "Hold"), ("people", "B, C, D"), ("batch", "Call 4"),
            ("attempt", "3"), ("duplicate", "Rejected"),
            ("help", "No"), ("repair", "Move on immediately"),
        ]:
            page.locator(f'[name="{key}"]').select_option(label=value if correct else "Unsure")
        if correct:
            page.locator('[name="amount"]').fill("90")
            page.locator('[name="remaining"]').fill("61.25")
        page.locator("form button").click()
        expect(page.locator("#results h2")).to_have_text(f"{4 if correct else 0} of 4 tasks correct")
        with page.expect_download() as saved:
            page.locator("#save").click()
        record = json.loads(saved.value.path().read_text())
        assert record["results"] == [correct] * 4
        assert record["exercise"] == "payoutdiff.review.v2"
        assert record["independentWithin90"] == correct
        if correct:
            assert record["firstResponse"]["seconds"] <= record["firstCorrectSeconds"] <= record["elapsedSeconds"]
        else:
            assert record["firstCorrectSeconds"] is None
        assert record["firstResponse"]["value"] == ("Hold" if correct else "Unsure")
        assert 0 <= record["firstResponse"]["seconds"] <= record["elapsedSeconds"]
        page.close()
        assert not errors, errors
    print("Synthetic review exercise passed")


if __name__ == "__main__":
    document = Path("dist/PayoutDiff.html").read_text(encoding="utf-8")
    with sync_playwright() as api:
        chromium = api.chromium.launch(executable_path=os.getenv("CHROMIUM_PATH"))
        exercise(chromium)
        missing_horizon(chromium, document)
        for size in SIZES:
            review(chromium, document, *size)
        chromium.close()
