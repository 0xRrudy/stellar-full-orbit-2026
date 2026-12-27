"""Offline browser checks for the local build or the published ZIP."""
import argparse
import json
import os
import re
from pathlib import Path
from zipfile import ZipFile

from playwright.sync_api import expect, sync_playwright

SIZES = [(1440, 980), (1024, 768), (900, 960), (768, 850), (390, 844), (320, 720)]


def offline_page(browser, *, mock_http=False, **options):
    # WebKit applies network emulation to local File reads as well. Block
    # network routes instead. Firefox needs routing enabled for the mock 503.
    emulate = browser.browser_type.name != "webkit" and not mock_http
    page = browser.new_page(offline=emulate, **options)
    if not emulate:
        page.route(re.compile(r"^https?://"), lambda route: route.abort())
    return page


def bundled_snapshot(page, name):
    # The packaged dashboard must work without a build directory or a server.
    return page.evaluate("""async name => {
        const report = await fetch(window.files["report.json"]).then(r => r.json());
        return report.checks[name];
    }""", name)


def check_columns(locator):
    # Document width can still pass when a nested table clips the last column.
    assert locator.count()
    assert locator.evaluate_all("""nodes => nodes.every(el => el.clientWidth > 0
        && el.scrollWidth <= el.clientWidth + 1)"""), locator


def check_numbers(locator):
    # Measure the text, excluding column labels, punctuation in adjacent text
    # nodes and pseudo-elements. A long amount must stay on one line.
    assert locator.count()
    assert locator.evaluate_all(r"""nodes => nodes.every(el => {
        if (!el.getClientRects().length) return false;
        const walker = document.createTreeWalker(el, NodeFilter.SHOW_TEXT);
        let node;
        while ((node = walker.nextNode())) {
            for (const m of node.data.matchAll(/\d+\.\d+/g)) {
                const range = new Range();
                range.setStart(node, m.index);
                range.setEnd(node, m.index + m[0].length);
                if (new Set([...range.getClientRects()].map(r => Math.round(r.y))).size !== 1)
                    return false;
            }
        }
        return true;
    })"""), locator


def review(browser, html, width, height):
    errors = []
    page = offline_page(browser, viewport={"width": width, "height": height})
    page.set_default_timeout(8500)
    page.on("pageerror", lambda error: errors.append(str(error)))
    page.on("requestfailed", lambda request: errors.append(request.url[:100]))
    page.on("request", lambda r: errors.append(r.url[:100]) if r.url.startswith("http") else None)
    page.set_content(html, wait_until="networkidle")
    # React keeps visited workspaces mounted while hidden. File pickers are
    # themselves hidden, so scope to the active workspace and its descendants.
    def find(selector):
        active = page.locator("header *, nav *, main > :visible, main > :visible *, footer *")
        return page.locator(selector).and_(active)

    def check_width():
        assert page.evaluate("document.documentElement.scrollWidth") == width
        assert find(".tabs").evaluate("el => el.scrollWidth === el.clientWidth")

    def switch(name):
        find(f'nav a[href="#{name}"]').click()
        expect(find('nav a[aria-current="page"]')).to_have_attribute("href", "#" + name)
        check_width()

    check_width()
    page.locator(".skip").focus()
    page.keyboard.press("Enter")
    expect(page.locator("main")).to_be_focused()
    find(".download").click()
    expect(find(".menu a")).to_have_count(4)
    assert find(".menu").evaluate("el => el.getBoundingClientRect().bottom <= document.querySelector('nav').getBoundingClientRect().top")
    find(".menu a").first.focus()
    page.keyboard.press("Escape")
    expect(find(".menu")).to_have_count(0)
    expect(find(".download")).to_be_focused()
    if browser.browser_type.name == "chromium":
        find(".download").click()
        find(".menu a").last.focus()
        page.keyboard.press("Tab")
        expect(find("nav a").first).to_be_focused()
        expect(find(".menu")).to_have_count(0)
    find('.queueactions a[href="#diff"]').click()
    expect(page.locator("main")).to_be_focused()
    expect(find(".diffdecision .verdict")).to_have_text("HOLD")
    expect(find(".diffhead").first).to_contain_text("First change · #3")
    expect(find(".diffrows tbody tr").nth(1)).to_contain_text("Newly late")
    expect(find(".diffrows tfoot")).to_contain_text("Same total")
    check_width()
    find('.comparison-options a[href="#exports"]').click()
    expect(find(".exreview .exgap").first).to_have_text("2 of 100 open · 101 total")
    expect(find(".exreview tbody tr")).to_have_count(4)
    expect(find(".exstats small").first).to_have_text("Successful amount · DEMO")
    expect(find(".exreview tbody tr").nth(1)).to_contain_text("PENDING")
    expect(find(".exreview tbody tr").nth(2)).to_contain_text("FAILED")
    expect(find(".exsteps")).to_contain_text("Row 50 · PENDING")
    expect(find(".exsteps")).to_contain_text("Row 51 · FAILED")
    expect(find(".exstats strong").nth(2)).to_have_text("101")
    expect(find(".exstats strong").last).to_have_text("4")
    expect(find(".exscope small").first).to_contain_text("100 of 102")
    check_width()
    find(".exscope button").first.click()
    expect(find(".exreview tbody tr")).to_have_count(10)
    find(".exscope button").last.click()
    expect(find(".exreview tbody tr").first).to_contain_text("Row 11")
    find(".exmodes button").nth(1).click()
    expect(find(".exreview .exok").first).to_have_text("All reported successful")
    expect(find(".exsteps")).to_have_count(0)
    find(".exmodes button").nth(2).click()
    expect(find(".exreview tbody tr").last).to_contain_text("Still open")
    expect(find(".exstats strong").nth(1)).to_have_text("0")
    find(".exmodes button").nth(3).click()
    expect(find(".exreason")).to_contain_text("RECHECK")
    expect(find(".exreport")).to_have_count(0)
    find(".exreason button").click()
    expect(find(".exstats strong").nth(1)).to_have_text("101")
    find(".exmodes button").nth(4).click()
    expect(find(".exscope small").first).to_contain_text("Unique receiver ID")
    expect(find(".exstats strong").nth(1)).to_have_text("0.1")
    expect(find(".exreview tbody tr")).to_have_count(1)
    check_width()
    find(".exmodes button").nth(5).click()
    expect(find(".exstats strong").nth(1)).to_have_text("0")
    expect(find(".exreview tbody tr")).to_have_count(2)
    expect(find(".exreview tbody tr").first).to_contain_text("Status changed")
    expect(find(".exreview tbody tr").last).to_contain_text("Still open")
    expect(find(".exsteps")).to_contain_text("Row 50 · CANCELED · 50 DEMO")
    expect(find(".exstats strong").last).to_have_text("1")
    expect(find(".exsteps")).to_contain_text("check settlement")
    check_width()
    find(".exmodes button").last.click()
    expect(find(".exreport")).to_have_count(0)
    for i, name in enumerate(["instructions", "base", "change"]):
        find(".expickers input").nth(i).set_input_files("fixtures/exports/"+name+".csv")
        expect(find(".expickers small").nth(i)).to_have_text("Loaded")
    expect(find(".exreport")).to_have_count(0)
    find(".exload input[type=checkbox]").check()
    expect(find(".exreview .exgap").first).to_have_text("2 of 3 open · 400 total")
    check_width()
    with page.expect_download() as saved:
        find(".exreview .exlinks button").first.click()
    content = saved.value.path().read_text()
    assert "1,100,SUCCESS,PENDING,New gap" in content and "PAY01" not in content
    assert content.splitlines()[0].endswith(",asset_code")
    assert all(line.endswith(",DEMO") for line in content.splitlines()[1:])
    find(".expickers input").last.set_input_files({"name":"broken.csv", "mimeType":"text/csv","buffer":b"broken"})
    expect(find(".exload [role=alert]")).to_contain_text("RECHECK")
    expect(find(".exreport")).to_have_count(0)
    find('.exportview a[href="#diff"]').click()
    expect(find(".diffdecision .verdict")).to_have_text("HOLD")
    if width == 1440:
        with page.expect_download() as saved:
            find(".diffsummary").click()
        md = saved.value.path().read_text()
        assert "Newly late rows · 2" in md and "No longer late · 3" in md
        assert "| Paid by cutoff | 45 | 45 |" in md
        with page.expect_download() as saved:
            find(".diffcsv").click()
        assert saved.value.suggested_filename == "all-claims.csv"
        assert saved.value.path().read_text().splitlines()[2] == "2,45,no,45,1,no,0,0,0,yes,45"
        for i,path in enumerate(["action/index.mjs", "fixtures/equal/policy.json", "fixtures/equal/base.json", "fixtures/equal/change.json"]):
            with page.expect_download() as saved:
                find(".comparison .caserun .caselinks button").nth(i).click()
            record = saved.value.path().read_bytes()
            expected = Path(path).read_bytes()
            assert record == expected if i == 0 else json.loads(record) == json.loads(expected)
    find(".difffix").click()
    expect(find(".diffdecision .verdict")).to_have_text("PASS")
    expect(find(".diffhead").first).to_contain_text("First change · #2")
    expect(find(".diffdecision dl")).to_contain_text("Held at cutoff10")
    check_width()
    find(".comparison .casetoggle button").last.click()
    expect(find(".diffdecision")).to_have_count(0)
    find(".diffinput .primary").click()
    expect(find(".diffdecision .verdict")).to_have_text("HOLD")
    expect(find(".diffcards")).to_be_focused()
    expect(find(".diffbrief" if width <= 820 else ".diffdecision h2")).to_be_in_viewport()
    inputs = find(".diffinput textarea")
    inputs.last.fill(Path("fixtures/equal/fix.json").read_text())
    expect(find(".diffdecision")).to_have_count(0)
    find(".diffinput .primary").click()
    expect(find(".diffdecision .verdict")).to_have_text("PASS")
    if width in (320, 1024):
        fixed = json.loads(inputs.last.input_value())
        for broken, message in [
            (dict(fixed, retry="1"), "0.0000001 extra on retry"),
            (dict(fixed, recovery=["0", "0", "0"]), "Recovery must settle"),
            (json.loads(inputs.nth(1).input_value()), "45 late at cutoff"),
        ]:
            inputs.last.fill(json.dumps(broken))
            find(".diffinput .primary").press("Enter")
            expect(find(".diffdecision .verdict")).to_have_text("HOLD")
            expect(find(".diffdecision h2")).to_contain_text(message)
            expect(find(".diffbrief")).to_contain_text(message)
            expect(find(".diffcards")).to_be_focused()
            check_width()
    check_width()
    inputs.nth(1).fill('{"private-test":5,"private-test":4}')
    expect(find(".diffsummary")).to_have_count(0)
    find(".diffinput .primary").click()
    expect(find(".diffinput [role=alert]")).to_contain_text("Baseline credits · Repeated field")
    expect(inputs.nth(1)).to_be_focused()
    expect(inputs.nth(1)).to_have_attribute("aria-invalid", "true")
    assert "private-test" not in find(".diffinput [role=alert]").inner_text()
    expect(find(".diffdecision")).to_have_count(0)
    find(".diffinput .out").last.click()
    expect(inputs.nth(1)).to_have_value("")
    expect(find(".diffinput [aria-invalid=true]")).to_have_count(0)
    if width in (320, 1024):
        policy = dict(format="payoutdiff.policy.v1", amounts=["700000000001.0000001"], blocked=[], attempts=1)
        total = "7000000000010000001"
        paid = dict(format="payoutdiff.credits.v1", window=[dict(row=1, credit=total)],
                    held="0", recovery=["0"], finalReserve="0", retry="0")
        delayed = dict(paid, window=[dict(row=1, credit="0")], held=total, recovery=[total])
        for i, item in enumerate([policy, paid, delayed]):
            inputs.nth(i).fill(json.dumps(item))
        find(".diffinput .primary").click()
        expect(find(".diffdecision h2")).to_contain_text(policy["amounts"][0])
        expect(find(".diffrows")).to_be_visible()
        check_numbers(find(".diffrows tbody, .difftrack > div, .diffdecision h2, .diffdecision dd"))
        check_columns(find(".diffrows, .diffslots, .diffdecision"))
    check_width()
    find(".comparison .headline a").click()
    find('.queueactions a[href="#case"]').click()
    expect(find(".caseverdict h2")).to_have_text("100.03 DEMO late")
    for idx, amount in enumerate(["200.05","100.03","0"]):
        find(".casetoggle button").nth(idx).click()
        expect(find(".caseverdict h2")).to_have_text(amount+" DEMO late")
        expect(find(".caseverdict .verdict")).to_have_text("PASS" if idx==2 else "HOLD")
        check_width()
    find(".casecustom summary").click()
    find(".casecustom .primary").click()
    expect(find(".customresult")).to_contain_text("HOLD")
    expect(find(".customresult")).to_be_focused()
    expect(find(".customresult")).to_be_in_viewport()
    find(".casecustom button.out").first.click()
    expect(find(".customresult")).to_have_count(0)
    find(".casecustom .primary").click()
    expect(find(".customresult")).to_contain_text("PASS")
    check_width()
    find(".casefields textarea").last.fill('{"private-test":broken}')
    find(".casecustom .primary").click()
    expect(find(".customresult")).to_have_count(0)
    expect(find(".casecustom [role=alert]")).to_contain_text("RECHECK · Candidate credits · Invalid JSON")
    expect(find(".casecustom textarea").last).to_be_focused()
    assert "private-test" not in find(".casecustom [role=alert]").inner_text()
    if width==1440:
        for i,path in enumerate(["action/index.mjs","fixtures/sdp/policy.json","fixtures/sdp/move.json"]):
            with page.expect_download() as saved:
                find(".caserun .caselinks button").nth(i).click()
            data=saved.value.path().read_bytes()
            if i==0:
                assert data==Path(path).read_bytes()
            else:
                assert json.loads(data)==json.loads(Path(path).read_bytes())
        with page.expect_download() as saved:
            find(".caseverdict button").click()
        assert "PayoutDiff · PASS" in saved.value.path().read_text()
    find(".opencase .headline a").click()
    find('.queueactions a[href="#exports"]').click()
    expect(find(".exstats strong").nth(1)).to_have_text("101")
    find('.exportview a[href="#review"]').click()
    find('.walkrail a[href="#exports"]').click()
    expect(find(".exstats strong").nth(1)).to_have_text("101")
    find('.brand').click()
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
    find(".savedcheck summary").click()
    expect(find(".savedcheck strong")).to_contain_text("52 transactions · 29 calls · 20 credits")
    expect(find(".savedcheck strong")).to_contain_text("SHA-256 checks passed")
    check_width()
    expect(find(".vstate")).to_contain_text("No live check")
    find(".walkbuttons .out").click()
    expect(find(".decisioncard h2")).to_have_text("70 DEMO late")
    find(".walkbuttons .primary").click()
    expect(find(".proofcard .hlink")).to_have_count(6)
    expect(find(".watchdemo")).to_have_count(0)
    expect(find(".pr-runs a")).to_have_count(2)
    expect(find(".pr-proof .pr-details")).to_have_attribute("href", "https://github.com/0xRrudy/stellar-full-orbit-2026/blob/main/docs/field-test.md")
    find('.diffnext[href="#schedules"]').click()
    expect(find(".schedules h1")).to_contain_text("No overlap")
    expect(find(".schedule-verdict")).to_contain_text("0 of 4 recipients in common")
    expect(find(".schedule-verdict")).to_contain_text("Newly late rows · 2, 5, 6, 9")
    expect(find(".diffhead").first).to_contain_text("First change · #6")
    expect(find(".diffdecision .verdict")).to_have_text("HOLD")
    expect(find(".schedule-rows .credited")).to_have_count(8)
    check_columns(find(".schedule-rows, .schedule-run, .diffrows"))
    check_width()
    find(".schedule-verdict button").press("Enter")
    expect(find(".diffdecision .verdict")).to_have_text("PASS")
    expect(find(".schedule-verdict")).to_contain_text("440 paid · 10 reserved")
    expect(find(".schedule-verdict button")).to_be_focused()
    expect(find(".schedule-rows .credited")).to_have_count(12)
    check_width()
    find(".schedule-verdict button").click()
    select = find(".schedule-pick select")
    expect(select.last.locator("option")).to_have_count(70)
    select.last.select_option("0")
    expect(find(".schedule-sum").last).to_contain_text("140 DEMO")
    expect(find(".schedule-verdict")).to_contain_text("2 of 4 recipients in common")
    select.first.select_option("69")
    expect(find(".schedule-sum").first).to_contain_text("300 DEMO")
    expect(select.last.locator("option[value='69']")).to_be_disabled()
    if width == 1440:
        with page.expect_download() as saved:
            find(".schedule-tools button").last.click()
        lines = saved.value.path().read_text().splitlines()
        assert len(lines) == 72 and lines[-1].endswith(",440,10,450,0")
    find(".schedule-tools button").first.click()
    expect(find(".schedules h1")).to_contain_text("No overlap")
    expect(find(".diffdecision dl")).to_contain_text("Held at cutoff230")
    check_width()
    find('.schedules .casesources a[href="#review/check"]').click()
    find('.diffnext[href="#diff"]').click()
    expect(find(".diffhead").first).to_contain_text("First change · #3")
    expect(find(".diffdecision .verdict")).to_have_text("HOLD")
    find(".difffix").press("Enter")
    expect(find(".diffdecision .verdict")).to_have_text("PASS")
    expect(find(".difffix")).to_be_focused()
    find('.casesources a[href="#review/check"]').click()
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
    snap = bundled_snapshot(page, "fifo")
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
    expect(find(".pfrecipients")).to_be_hidden()
    expect(find(".pfdownload")).to_be_disabled()
    find(".preflight .importnotice button").click()
    expect(find(".preflight .importsource")).to_contain_text("preflight.json")
    expect(find(".pfdownload")).to_be_enabled()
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
    sim_picker.set_input_files({"name": "ambiguous.json", "mimeType": "application/json", "buffer": b'{"amounts":["1"],"amounts":["100"]}'})
    expect(find(".sim .laberror")).to_contain_text("Repeated field")
    expect(find(".simcontrols textarea")).to_have_value("10, 20, 30, 40")
    sim_picker.set_input_files({"name": "rounded.json", "mimeType": "application/json",
                                "buffer": b'{"amounts":["1","2"],"blocked":[1],"attempts":1.99999999999999999,"retries":0}'})
    expect(find(".sim .laberror")).to_contain_text("whole numbers")
    expect(find(".simcontrols input[type=number]")).to_have_value("5")
    find(".simcontrols input[type=text]").fill("1,2,3,4")
    expect(find(".simout .badge")).to_have_text("NO ELIGIBLE CLAIMS")
    sim_picker.set_input_files("fixtures/second-row.csv")
    expect(find(".csvhint")).to_contain_text("row 1 blocked")
    expect(find(".blockednow")).to_contain_text("Row 1 (A)")
    find(".simcontrols input[type=text]").fill("2")
    expect(find(".csvhint")).to_have_count(0)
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
    expect(find(".simout")).to_be_hidden()
    expect(find(".saveplan")).to_be_disabled()
    expect(find(".hostcard")).to_have_count(1)
    find(".sim .importnotice button").click()
    expect(find(".sim .importsource")).to_contain_text("run-100.json")
    expect(find(".saveplan")).to_be_enabled()
    expect(find(".saved")).to_contain_text("99 DEMO")
    check_width()
    check_columns(find(".hostcard .tablebox"))
    switch("fifo")
    check_columns(find(".costcard .tablebox"))
    find('button[aria-label="Inspect claim C"]').click()
    expect(find("dialog")).to_contain_text("+30 DEMO")
    page.keyboard.press("Escape")
    expect(find('button[aria-label="Inspect claim C"]')).to_be_focused()
    find("button.primary").click()
    expect(find("h1")).to_contain_text("All four claims")
    expect(find(".verdict")).to_contain_text("Hold release")
    find(".download").click()
    for name in ["split", "atomic", "healthy", "evidence"]:
        switch(name)
        expect(find(".menu")).to_have_count(0)
    find(".check button").click()
    expect(find(".check")).to_contain_text("RECHECK")
    find(".check button").click()
    find(".filters select").select_option(label="FIFO")
    find("input[type=search]").fill("call 4")
    expect(find("tbody tr")).to_have_count(1)
    expect(find("tbody tr")).to_contain_text("d76df1a")
    expect(find(".receipt-ledger")).to_be_visible()
    expect(find(".receipt-tx button")).to_be_visible()
    if width <= 390:
        assert find(".receipt-tx a, .receipt-tx button").evaluate_all(
            """nodes => nodes.length === 3 && nodes.every(el => {
                const rect = el.getBoundingClientRect();
                return rect.height >= 32 && rect.width >= 32;
            })""")
    find("input[type=search]").fill("D +40")
    expect(find(".receipt-amount").first).to_contain_text("D +40")
    find(".download").click()
    with page.expect_download() as event:
        find('.menu a[download="archive.json"]').click()
    assert event.value.path().read_bytes() == Path("evidence/archive.json").read_bytes()
    if width == 1440:
        find(".download").click()
        with page.expect_download() as checksum:
            find('.menu a[download="SHA256SUMS"]').click()
        assert checksum.value.suggested_filename == "SHA256SUMS"
        assert checksum.value.path().read_bytes() == Path("evidence/SHA256SUMS").read_bytes()

    switch("lab")
    expect(find("button.labrow")).to_have_count(9)
    check_numbers(find("button.labrow"))
    check_columns(find("button.labrow"))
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
    expect(find("button.labrow").first).to_be_hidden()
    for name in ["Review", "Recording", "Policies"]:
        expect(find(f'.labcontrol>button:has-text("{name}")')).to_be_disabled()
    find(".lab .importnotice button").click()
    expect(find("button.labrow").first).to_be_visible()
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
    page = offline_page(browser, mock_http=True)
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
    page.locator(".savedcheck summary").click()
    expect(page.locator(".savedcheck strong")).to_contain_text("Saved match")
    expect(page.locator(".vstate")).to_contain_text("RECHECK")
    assert hits == ["https://horizon-testnet.stellar.org/"], hits
    expect(page.locator(".receipts tbody tr")).to_have_count(52)
    page.close()
    print("Unavailable Horizon leaves the saved receipts accessible")



def file_recovery(browser, html):
    page = offline_page(browser, viewport={"width": 320, "height": 720})
    page.set_default_timeout(5500)
    errors = []
    page.on("pageerror", lambda error: errors.append(str(error)))
    page.on("request", lambda r: errors.append(r.url[:100]) if r.url.startswith("http") else None)
    page.set_content(html, wait_until="networkidle")
    page.evaluate("""() => {
        const read = File.prototype.arrayBuffer;
        File.prototype.arrayBuffer = function() {
            if (!this.name.startsWith("slow-")) return read.call(this);
            return new Promise(resolve => {
                document.documentElement.dataset.reading = this.name;
                window.finishRead = () => {
                    delete document.documentElement.dataset.reading;
                    delete window.finishRead;
                    resolve(read.call(this));
                };
            });
        };
    }""")
    def switch(name):
        page.locator(f'nav a[href="#{name}"]').click()
        expect(page.locator('nav a[aria-current="page"]')).to_have_attribute("href", "#" + name)
    def upload(name, data):
        page.locator("main > :visible input[type=file]").set_input_files({
            "name":name, "mimeType":"text/csv" if name.endswith(".csv") else "application/json",
            "buffer":data if isinstance(data, bytes) else data.encode()})
        if name.startswith("slow-"):
            expect(page.locator("html")).to_have_attribute("data-reading", name)
    def finish():
        page.evaluate("window.finishRead()")
        page.evaluate("new Promise(done => requestAnimationFrame(() => requestAnimationFrame(done)))")

    page.locator('.queueactions a[href="#diff"]').click()
    own = page.get_by_role("button", name="Use my traces")
    own.click()
    pickers = page.locator(".diffinput input[type=file]")
    compare = page.locator(".diffinput .primary")
    decision = page.locator(".diffdecision .verdict")
    def select_file(i, name, data):
        pickers.nth(i).set_input_files({
            "name": name, "mimeType": "application/json", "buffer": data,
        })
        if name.startswith("slow-"):
            expect(page.locator("html")).to_have_attribute("data-reading", name)
            expect(compare).to_be_disabled()
            expect(page.locator(".diffsummary")).to_have_count(0)
        else:
            expect(page.locator(".diffinput .fieldsource").nth(i)).to_have_text(name)

    fix = Path("fixtures/equal/fix.json").read_bytes()
    select_file(2, "수정.json", fix)
    compare.click()
    expect(decision).to_have_text("PASS")
    for invalid, hint in [(b"private-token\xff", "UTF-8"), (b"x" * 524289, "512 KiB")]:
        pickers.last.set_input_files({"name": "bad.json", "mimeType": "application/json", "buffer": invalid})
        expect(compare).to_be_disabled()
        expect(page.locator(".diffinput [role=alert]")).to_contain_text(hint)
        expect(decision).to_have_count(0)
        expect(page.locator(".diffsummary")).to_have_count(0)
        assert "private-token" not in page.locator("body").inner_text()
    select_file(2, "slow-fix.json", fix)
    select_file(2, "change.json", Path("fixtures/equal/change.json").read_bytes())
    finish()
    compare.click()
    expect(decision).to_have_text("HOLD")
    select_file(2, "slow-hidden.json", fix)
    page.get_by_role("button", name="Changed order").click()
    finish()
    own.click()
    expect(decision).to_have_count(0)
    expect(page.locator(".diffinput .fieldsource").last).to_have_text("change.json")
    expect(compare).to_be_enabled()

    # The last eligible row loses its credit on the last allowed attempt.
    policy = dict(format="payoutdiff.policy.v1", amounts=["1"]*1000, blocked=[1], attempts=4000)
    candidate = dict(format="payoutdiff.credits.v1", window=[dict(row=1, credit="0")]*4000,
                     held="10000000000", recovery=["10000000"]*1000, finalReserve="0", retry="0")
    base = dict(candidate, window=candidate["window"][:-1] + [dict(row=1000, credit="10000000")],
                held="9990000000", recovery=candidate["recovery"][:-1] + ["0"])
    for i, item in enumerate([policy, base, candidate]):
        select_file(i, f"run-{i}.json", json.dumps(item).encode())
    compare.click()
    expect(decision).to_have_text("HOLD")
    expect(page.locator(".diffhead").first).to_contain_text("First change · #4000")
    page.locator(".diffpages button").last.click()
    page.locator(".diffgrid select").select_option("Newly late")
    expect(page.locator(".diffrows tbody tr")).to_have_count(1)
    expect(page.locator(".diffrows tbody tr")).to_contain_text("Row 1000")
    check_columns(page.locator(".diffrows, .diffslots, .diffdecision"))
    assert page.evaluate("document.documentElement.scrollWidth") == 320

    switch("policy")
    amounts = page.locator(".sim textarea")
    upload("한글.csv", "\ufeffamount\n10.5\n20.75")
    expect(amounts).to_have_value("10.5, 20.75")
    upload("broken.csv", b"amount\n10\n\xff")
    expect(page.locator(".sim [role=alert]")).to_contain_text("UTF-8")
    expect(amounts).to_have_value("10.5, 20.75")
    amounts.fill("1, 2, 3, 4")
    blocked = page.locator(".simcontrols input[type=text]")
    blocked.fill("")
    blocked.evaluate(r"""el => {
        const event = new Event("paste", { bubbles:true, cancelable:true });
        Object.defineProperty(event, "clipboardData", { value: { getData: () => "1\r\n3\r\n" } });
        el.dispatchEvent(event);
    }""")
    expect(blocked).to_have_value("1, 3")
    expect(page.locator(".blockednow")).to_contain_text("Row 3")
    amounts.fill("1, 1.12345678, 3")
    expect(page.locator(".simout[role=alert]")).to_contain_text("row 2")
    amounts.fill("10, 700000000001.0000001, 200000000002.0000003, 2")
    page.locator(".simcontrols select").select_option("always")
    page.locator(".simout summary").click()
    check_columns(page.locator(".simout .tablebox"))
    check_numbers(page.locator(".simout .saved, .simout tbody"))
    upload("slow-first.csv", "amount\n100\n200")
    expect(page.locator(".simout")).to_be_hidden()
    expect(page.locator(".saveplan")).to_be_disabled()
    upload("second.csv", "amount\n8\n9")
    expect(amounts).to_have_value("8, 9")
    finish()
    expect(amounts).to_have_value("8, 9")
    upload("blank.csv", "amount\n10\n\n30")
    expect(page.locator(".sim .laberror")).to_contain_text("data row 2")
    expect(amounts).to_have_value("8, 9")
    upload("slow-last.csv", "amount\n1")
    page.get_by_role("button", name="Reset", exact=True).click()
    finish()
    expect(amounts).to_have_value("10, 20, 30, 40")
    amounts.fill("50.25, 0.0000001, 1024")
    page.locator(".simcontrols select").select_option("2")
    upload("slow-tab.csv", "amount\n4000")
    switch("lab")
    finish()
    page.locator(".lab input[type=file]").set_input_files("fixtures/recordings/grants.json")
    expect(page.locator(".filename")).to_contain_text("grants.json")
    upload("bad.json", '{"x":private-token}')
    expect(page.locator(".lab .laberror")).to_contain_text("Invalid JSON")
    assert "private-token" not in page.locator("body").inner_text()
    page.locator(".lab .importnotice button").click()
    upload("slow-lab.json", Path("fixtures/recordings/queue.json").read_bytes())
    review = page.locator(".labcontrol>button:has-text('Review')")
    expect(review).to_be_disabled()
    page.get_by_role("button", name="Cancel read").click()
    finish()
    expect(review).to_be_enabled()
    expect(page.locator(".lab .filename")).to_contain_text("grants.json")
    switch("policy")
    expect(amounts).to_have_value("50.25, 0.0000001, 1024")
    expect(page.locator(".simcontrols select")).to_have_value("2")
    expect(page.locator(".saveplan")).to_be_enabled()
    switch("preflight")
    snap = bundled_snapshot(page, "healthy")
    snap["rows"] = [{"amount":"9223372036.8547758","status":"ready"} for _ in range(100)]
    snap["rows"][0]["status"] = "unauthorized"
    snap["code"] = "TESTUNIT1234"
    upload("batch.json", json.dumps(snap))
    expect(page.locator(".pfsummary")).to_contain_text("99 of 100")
    expect(page.locator(".pftrials button")).to_have_count(99)
    check_columns(page.locator(".pftable, .pfoptions, .pftrials"))
    check_numbers(page.locator(".pfresult, .pftable tbody, .pfoptions, .pftrials"))
    page.locator(".pfbudget select").select_option("101")
    page.locator(".pfoptions button").last.click()
    upload("slow-batch.json", json.dumps(bundled_snapshot(page, "fifo")))
    expect(page.locator(".pfdownload")).to_be_disabled()
    expect(page.locator(".pfresult")).to_be_hidden()
    page.get_by_role("button", name="Cancel read").click()
    finish()
    expect(page.locator(".pfsummary")).to_contain_text("99 of 100")
    expect(page.locator(".pfbudget select")).to_have_value("101")
    assert page.evaluate("document.documentElement.scrollWidth") == 320
    switch("lab")
    expect(page.locator(".filename")).to_contain_text("grants.json")
    page.get_by_role("button",name="Clear import").click()
    expect(page.locator(".filename")).to_have_count(0)
    expect(page.locator("button.labrow")).to_have_count(9)
    switch("preflight")
    expect(page.locator(".pfbudget select")).to_have_value("101")
    expect(page.locator(".pfresult")).to_contain_text("99 of 99")
    page.get_by_role("button",name="Clear import").click()
    expect(page.locator(".pfsummary")).to_contain_text("3 of 4")
    switch("policy")
    plan = dict(amounts=["0.0000001"]*1000, blocked=list(range(1,1001)), attempts=4000, retries=8)
    upload("max.json", json.dumps(plan))
    expect(page.locator(".simout .badge")).to_have_text("NO ELIGIBLE CLAIMS")
    assert page.evaluate("document.documentElement.scrollWidth") == 320
    with page.expect_download() as saved:
        page.locator(".saveplan").click()
    assert json.loads(saved.value.path().read_text()) == plan
    page.close()
    assert not errors, errors
    print("File ordering, reset, navigation, privacy, 100 trustlines and 1,000 claims passed")


def failure_modes(browser, html):
    page = offline_page(browser, java_script_enabled=False)
    page.set_content(html)
    assert "needs JavaScript" in page.locator("body").inner_text()
    page.close()
    for case in ("corrupt", "no-wasm", "missing-lab", "missing-saved", "changed-meta", "changed-schedules"):
        page = offline_page(browser)
        page.set_default_timeout(5000)
        errors = []
        page.on("pageerror", lambda error: errors.append(str(error)))
        page.on("request", lambda r: errors.append(r.url[:100]) if r.url.startswith("http") else None)
        if case == "no-wasm":
            page.evaluate("window.WebAssembly = undefined")
        else:
            page.evaluate("""mode => {
              const real = window.fetch;
              let failed = false;
              window.fetch = async (url, options) => {
                if (mode === "missing-saved" && url === window.files["horizon.json"])
                  return new Response("null");
                if (!failed && mode === "missing-lab" && url === window.files["lab.json"]) {
                  failed = true;
                  return new Response("", {status:404});
                }
                const response = await real(url, options);
                if (!failed && mode === "changed-schedules" && url === window.files["schedules.json"]) {
                    failed = true;
                    return new Response((await response.text()).replace('"retry":"0"', '"retry":"1"'));
                }
                if (mode === "changed-meta" && url === window.files["archive.json"]) {
                    // Same length and all Horizon fields still match. Only
                    // the digest check can detect this metadata change.
                    const raw = await response.text();
                    const meta = JSON.parse(raw).issue.meta;
                    const changed = (meta[0] === 'A' ? 'B' : 'A') + meta.slice(1);
                    return new Response(raw.replace(meta, changed));
                }
                if (!failed && mode === "corrupt" && url === window.files["report.json"]) {
                    failed = true;
                    const data = await response.json();
                    data.runs[2] = data.runs[1];
                    return new Response(JSON.stringify(data));
                }
                return response;
              };
            }""",case)
        page.set_content(html, wait_until="networkidle")
        if case == "corrupt":
            expect(page.locator("h1")).to_have_text("Recheck the archive")
            expect(page.locator(".verdict")).to_have_count(0)
            page.get_by_role("button", name="Retry report").click()
            expect(page.locator("h1")).to_contain_text("Three claims were late")
        else:
            if case == "changed-schedules":
                page.locator('.queueactions a[href="#schedules"]').click()
                expect(page.get_by_role("alert")).to_contain_text("No decision")
                expect(page.locator(".schedule-verdict")).to_have_count(0)
                page.get_by_role("button", name="Retry schedules").click()
                expect(page.locator(".schedule-verdict")).to_contain_text("HOLD")
            if case == "no-wasm":
                page.locator(".guideopen").click()
                page.locator(".walk:visible .walkbuttons .primary").click()
                expect(page.get_by_role("alert")).to_contain_text("Simulation unavailable")
                for tab in ("policy", "preflight"):
                    page.locator(f'nav a[href="#{tab}"]').click()
                    expect(page.get_by_role("alert")).to_contain_text("WebAssembly")
            page.locator('nav a[href="#lab"]').click()
            expect(page.locator("button.labrow")).to_have_count(9)
            if case == "missing-lab":
                expect(page.get_by_role("alert")).to_contain_text("Additional examples unavailable")
                page.locator(".lab input[type=file]").set_input_files("fixtures/recordings/grants.json")
                expect(page.locator("button.labrow")).to_have_count(3)
                page.get_by_role("button", name="Retry examples").click()
                expect(page.get_by_role("button", name="Grant rounds")).to_be_visible()
                expect(page.get_by_role("button", name="My file")).to_have_attribute("aria-pressed", "true")
                expect(page.locator(".lab .filename")).to_contain_text("grants.json")
                expect(page.locator("button.labrow")).to_have_count(3)
                page.get_by_role("button", name="All 16").click()
                expect(page.locator(".maptiles button")).to_have_count(16)
            page.locator('nav a[href="#evidence"]').click()
            expect(page.locator(".receipts tbody tr")).to_have_count(52)
            if case in ("missing-saved", "changed-meta"):
                page.locator(".savedcheck summary").click()
                expect(page.locator(".savedcheck strong")).to_contain_text("RECHECK")
                expect(page.locator(".vstate")).to_contain_text("No live check")
                if case == "changed-meta":
                    page.get_by_role("button", name="Check 11 calls").click()
                    expect(page.locator(".vstate")).to_contain_text("RECHECK")
                    expect(page.locator(".vstate")).to_contain_text("Reopen the original dashboard")
        page.close()
        assert not errors, errors
    print("Corrupt report, disabled scripts or WebAssembly and missing optional examples handled")


def repeated_review(browser, html):
    """Reuse one tab. Simulate older APIs and stall requests without contacting Horizon."""
    page = offline_page(browser, viewport={"width": 390, "height": 844})
    page.set_default_timeout(6500)
    errors = []
    page.on("pageerror", lambda e: errors.append(str(e)))
    page.on("request", lambda r: errors.append(r.url[:100]) if r.url.startswith("http") else None)
    page.evaluate("""() => {
        AbortSignal.any = undefined;
        AbortSignal.timeout = undefined;
        window.structuredClone = undefined;
        window.wasmCount = 0;
        WebAssembly.Instance = new Proxy(WebAssembly.Instance, {
            construct(target, args) {
                window.wasmCount++;
                return Reflect.construct(target, args);
            }
        });
    }""")
    page.set_content(html, wait_until="networkidle")
    find = page.locator
    find('nav a[href="#lab"]').click()
    expect(page.get_by_role("button", name="Grant rounds")).to_be_visible()
    find('nav a[href="#preflight"]').click()
    batch = bundled_snapshot(page, "healthy")
    batch["rows"] = [dict(amount="1", status="ready")] * 100
    find(".preflight input[type=file]").set_input_files({
        "name": "refresh.json", "mimeType": "application/json", "buffer": json.dumps(batch).encode()
    })
    expect(find(".pftrials button")).to_have_count(100)
    for i in range(12):
        find(".pfbudget select").select_option("100" if i % 2 else "99")
        expect(find(".pfresult")).to_contain_text("100 of 100" if i % 2 else "99 of 100")
    assert page.evaluate("window.wasmCount") == 1
    page.evaluate("""async () => {
        const original = window.fetch;
        const {responses} = await original(window.files["horizon.json"]).then(r => r.json());
        // Expose an increasing request ID for Playwright's built-in assertions.
        // Polling a JS expression can require eval, which the offline CSP blocks.
        const state = document.documentElement.dataset;
        let started = 0;
        window.fetch = async (url, options) => {
            if (url === window.stall) {
                window.stall = null;
                const id = String(++started);
                state.stalled = id;
                return new Promise((_, reject) => {
                    options.signal.addEventListener("abort", () => {
                        state.stopped = id;
                        reject(Error("cancelled"));
                    }, {once:true});
                });
            }
            if (Object.hasOwn(responses, url)) return new Response(JSON.stringify(responses[url]));
            return original(url, options);
        };
    }""")
    for cycle in range(2):
        saved, live = str(cycle*2+1), str(cycle*2+2)
        find('nav a[href="#evidence"]').click()
        expect(find(".receipts tbody tr")).to_have_count(52)
        find(".check button").click()
        expect(find(".check")).to_contain_text("RECHECK")
        find(".check button").click()
        page.evaluate('window.stall = window.files["archive.json"]; void 0')
        find(".savedcheck summary").click()
        expect(find("html")).to_have_attribute("data-stalled", saved)
        find(".savedcheck summary").click()
        expect(find("html")).to_have_attribute("data-stopped", saved)
        find(".savedcheck summary").click()
        expect(find(".savedcheck strong")).to_contain_text("Saved match")
        page.evaluate('window.stall = "https://horizon-testnet.stellar.org/"')
        find(".verify button").click()
        expect(find("html")).to_have_attribute("data-stalled", live)
        if cycle:
            find('nav a[href="#policy"]').click()
            expect(find(".simout .badge")).to_have_text("PASS")
        else:
            page.get_by_role("button", name="Stop check").click()
            expect(find(".vstate")).to_contain_text("Stopped")
            page.get_by_role("button", name="Check again").click()
            expect(find(".vstate")).to_contain_text("MATCH · 11 calls")
        expect(find("html")).to_have_attribute("data-stopped", live)
        find('nav a[href="#preflight"]').click()
        expect(find(".pfresult")).to_contain_text("100 of 100")
    assert page.evaluate("window.wasmCount") == 1
    page.close()
    assert not errors, errors
    print("Repeated 100-row checks, interrupted reads, simulated Horizon retry and older browser APIs passed")


def exercise(browser):
    """Synthetic responses test the exercise logic, without collecting user data."""
    html = Path("docs/pilot.html").read_text(encoding="utf-8")
    for width, correct in [(320, False), (1024, True)]:
        page = offline_page(browser, viewport={"width": width, "height": 720})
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
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--package", action="store_true", help="Test downloads/PayoutDiff.zip directly")
    if parser.parse_args().package:
        with ZipFile("downloads/PayoutDiff.zip") as archive:
            document = archive.read("PayoutDiff/PayoutDiff.html").decode("utf-8")
        print("Testing the HTML from downloads/PayoutDiff.zip")
    else:
        document = Path("dist/PayoutDiff.html").read_text(encoding="utf-8")
    with sync_playwright() as api:
        name = os.getenv("PAYOUTDIFF_BROWSER", "chromium")
        engine = {"chromium": api.chromium, "webkit": api.webkit, "firefox": api.firefox}[name]
        browser = engine.launch(executable_path=os.getenv(name.upper() + "_PATH"))
        print(f"Running {name} {browser.version}")
        file_recovery(browser, document)
        failure_modes(browser, document)
        repeated_review(browser, document)
        exercise(browser)
        missing_horizon(browser, document)
        for size in SIZES:
            review(browser, document, *size)
        browser.close()
