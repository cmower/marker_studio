"""Check the browser-to-config workflow at a GitHub Pages project subpath.

Run with Playwright and its Chromium browser installed. Pass the assembled
publication directory, or run with no arguments after preparing web/runtime.
"""

import json
import re
import sys
import tempfile
from functools import partial
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from threading import Thread

from playwright.sync_api import expect, sync_playwright

WEB = Path(__file__).resolve().parents[1]
SAMPLES = WEB.parent / "example" / "workbench"


def download_to(page, selector, path):
    with page.expect_download() as transfer:
        page.locator(selector).click()
    transfer.value.save_as(path)


def check_view_selection(page, url, output):
    page.goto(url + "#calibrate")
    page.reload()
    # Five rows of six genuinely different image positions fill the retained set.
    # Generate the images in the browser so the test also covers real corner detection.
    page.evaluate("""async () => {
        const canvas = document.createElement('canvas');
        canvas.width = 960;
        canvas.height = 720;
        const ctx = canvas.getContext('2d');
        function board(x, y) {
            ctx.fillStyle = 'white';
            ctx.fillRect(0, 0, 960, 720);
            ctx.fillStyle = 'black';
            for (let r = 0; r < 7; r++)
                for (let c = 0; c < 9; c++)
                    if ((c + r) % 2 === 0) ctx.fillRect(x + c*22, y + r*22, 22, 22);
        }
        const batch = new DataTransfer();
        async function addImage(x, y, name) {
            board(x, y);
            const blob = await new Promise(resolve => canvas.toBlob(resolve));
            batch.items.add(new File([blob], name, {type: 'image/png'}));
        }
        for (let r = 0; r < 5; r++) {
            for (let c = 0; c < 6; c++) {
                await addImage(45 + c*130, 45 + r*120, `board-${r}-${c}.png`);
                if (r === 0 && c === 0) await addImage(61, 57, 'shifted-board.png');
            }
        }
        const input = document.querySelector('#photos');
        input.files = batch.files;
        input.dispatchEvent(new Event('change'));
        // Simulate a webcam observing the first pose again with 20 px of hand motion.
        board(61, 57);
        navigator.mediaDevices.getUserMedia = async () => {
            const stream = canvas.captureStream(10);
            requestAnimationFrame(() => board(61, 57));
            return stream;
        };
    }""")
    count = page.locator("#count")
    expect(count).to_contain_text("30 retained", timeout=90000)
    expect(page.locator("#status")).to_contain_text("30 added · 1 skipped")
    page.get_by_role("button", name="Start camera").click()
    page.get_by_role("button", name="Capture checkerboard view").click()
    expect(page.locator("#status")).to_contain_text("too similar")
    expect(count).to_contain_text("30 retained")
    page.get_by_role("button", name="Stop camera").click()
    meters = page.locator("#coverage progress")
    before = meters.evaluate_all("(items) => items.map(i => i.value)")
    page.locator("#photos").set_input_files(SAMPLES / "board-01.jpg")
    expect(page.locator("#status")).to_contain_text("1 replacement")
    after = meters.evaluate_all("(items) => items.map(i => i.value)")
    assert all(new >= old for new, old in zip(after, before))
    assert after[2] > before[2] and after[3] > before[3]
    page.locator("#photos").set_input_files(sorted(SAMPLES.glob("board-*.jpg")))
    status = page.locator("#status")
    expect(status).to_contain_text("skipped", timeout=90000)
    summary = re.search(r"0 added · (\d+) replacements? · (\d+) skipped", status.inner_text())
    assert summary and sum(map(int, summary.groups())) == 8
    expect(count).to_contain_text("30 retained")
    page.locator("#solve").click()
    download_to(page, "#export", output / "bounded-camera.json")
    assert json.loads((output / "bounded-camera.json").read_text())["views"] == 30


def check_paper_sizes(page, url, output):
    def check_pdf(filename, width, height, pages=1):
        path = output / filename
        download_to(page, "#pdf", path)
        boxes = re.findall(rb"/MediaBox \[0 0 ([\d.]+) ([\d.]+)\]", path.read_bytes())
        assert len(boxes) == pages
        for w, h in boxes:
            assert abs(float(w) * 25.4 / 72 - width) < 0.001
            assert abs(float(h) * 25.4 / 72 - height) < 0.001

    page.goto(url + "#checkerboard")
    page.reload()
    sheet = page.locator("#paper")
    expect(sheet).to_have_value("A4")
    sheet.select_option("A5")
    expect(page.locator("#size")).to_have_value("25")
    expect(page.locator("#pdf")).to_be_disabled()
    expect(page.locator("#detail")).to_have_text("210 × 148 mm")
    page.get_by_role("button", name="Use 17 mm squares").click()
    expect(page.locator("#size")).to_have_value("17")
    for paper, w, h in [("A5", 210, 148), ("A2", 594, 420)]:
        sheet.select_option(paper)
        expect(page.locator("#sheet svg")).to_have_attribute("viewBox", f"0 0 {w} {h}")
        expect(page.locator("#sheet svg rect").nth(1)).to_have_attribute("width", "17")
        check_pdf(f"board-{paper}.pdf", w, h)
    # A large format also supports squares above the old 100 mm cap.
    sheet.select_option("A0")
    page.locator("#size").fill("110")
    check_pdf("board-A0.pdf", 1189, 841)
    page.get_by_role("navigation").get_by_text("Calibrate camera").click()
    expect(page.locator("#notes")).to_contain_text("110 mm squares")

    page.get_by_role("navigation").get_by_text("Generate markers").click()
    expect(sheet).to_have_value("A4")
    sheet.select_option("A5")
    page.get_by_text("Position & names", exact=True).click()
    page.locator("#position-corner").select_option("bottom-right")
    for axis, offset in [("x", 25), ("y", 30)]:
        field = page.locator("#marker-" + axis)
        field.fill(str(offset))
        field.press("Tab")
    for paper, w, h, side in [("A5", 210, 148, 50), ("A2", 594, 420, 200)]:
        sheet.select_option(paper)
        page.locator("#size").fill(str(side))
        expect(page.locator("#sheet svg")).to_have_attribute("viewBox", f"0 0 {w} {h}")
        check_pdf(f"marker-{paper}.pdf", w, h)
        path = output / f"marker-{paper}.json"
        download_to(page, "#layout", path)
        config = json.loads(path.read_text())
        assert config["page"]["size_mm"] == [w, h]
        assert config["marker_size_mm"] == side
        assert config["markers"][0]["page_center_mm"] == [w - 25 - side/2, h - 30 - side/2]
    page.locator("#print-mode").select_option("separate")
    page.locator("#marker-ids").fill("0, 1")
    check_pdf("markers-A2.pdf", 594, 420, pages=2)


def check_group_drag(page, url, output):
    page.goto(url + "#markers")
    page.locator("#marker-ids").fill("0-3")
    page.get_by_text("Position & names", exact=True).click()
    page.locator("#reference-marker").select_option("1")
    page.get_by_text("Position & names", exact=True).click()

    hits = page.locator("[data-marker]")
    def positions():
        return hits.evaluate_all("""els => Object.fromEntries(els.map(el =>
            [el.dataset.marker, [el.x.baseVal.value, el.y.baseVal.value]]))""")

    def drag_by(marker, dx, dy):
        hit = page.locator(f'[data-marker="{marker}"]')
        hit.scroll_into_view_if_needed()
        box = hit.bounding_box()
        x, y = box["x"] + box["width"]/2, box["y"] + box["height"]/2
        scale = page.locator("#sheet svg").bounding_box()["width"] / 297
        page.mouse.move(x, y)
        page.mouse.down()
        page.mouse.move(x + dx*scale, y + dy*scale, steps=5)
        page.mouse.up()

    first = page.locator('[data-marker="0"]')
    second = page.locator('[data-marker="2"]')
    first.click(modifiers=["Shift"])
    second.click(modifiers=["Shift"])
    selected = page.locator(".marker-hit.selected")
    expect(selected).to_have_count(2)
    before = positions()
    drag_by(2, -12, 5)
    after = positions()
    for marker in ["0", "2"]:
        assert abs(after[marker][0] - before[marker][0] + 12) < 0.7
        assert abs(after[marker][1] - before[marker][1] - 5) < 0.7
    assert after["1"] == before["1"] and after["3"] == before["3"]
    expect(selected).to_have_count(2)
    # The whole group stops together at the printable margin.
    drag_by(0, -140, 0)
    edge = positions()
    assert abs(edge["0"][0] + 1 - 10) < 0.001
    for axis in [0, 1]:
        assert abs((edge["0"][axis] - edge["2"][axis]) -
                   (before["0"][axis] - before["2"][axis])) < 0.001
    download_to(page, "#layout", output / "moved.json")
    layout = json.loads((output / "moved.json").read_text())
    for marker in layout["markers"]:
        x, y = edge[str(marker["id"])]
        cx, cy, _ = marker["center_m"]
        assert abs(cx*1000 - (x-edge["1"][0])) < 0.001
        assert abs(cy*1000 - (edge["1"][1]-y)) < 0.001

    second.click(modifiers=["Shift"])
    expect(selected).to_have_count(1)
    drag_by(0, 6, 0)
    assert positions()["2"] == edge["2"]
    second.click(modifiers=["Shift"])
    first.click()
    expect(selected).to_have_count(1)
    expect(first).to_have_class("marker-hit selected")


def check_sheet_editor(page, url, output):
    page.goto(url + "#markers")
    page.locator("#marker-ids").fill("7, 23")
    page.locator("#add-marker").click()
    expect(page.locator("#marker-ids")).to_have_value("7, 23, 24")
    page.get_by_text("Position & names", exact=True).click()
    page.locator("#reference-marker").select_option("23")
    page.locator("#active-marker").select_option("7")
    page.locator("#marker-name").fill("Front left")
    page.locator("#active-marker").select_option("24")
    page.locator("#marker-name").fill("Café β")
    page.locator("#active-marker").select_option("7")
    page.locator("#position-endpoint").select_option("centre")
    before = float(page.locator("#marker-x").input_value())
    hit = page.locator('[data-marker="7"]')
    hit.scroll_into_view_if_needed()
    box = hit.bounding_box()
    px_per_mm = page.locator("#sheet svg").bounding_box()["width"] / 297
    x, y = box["x"] + box["width"]/2, box["y"] + box["height"]/2
    page.mouse.move(x,y)
    page.mouse.down()
    page.mouse.move(x - 12 * px_per_mm, y, steps=5)
    page.mouse.up()
    assert abs(float(page.locator("#marker-x").input_value()) - (before-12)) < 1
    # Numeric and pointer moves both change the printed and exported centres.
    page.locator("#marker-x").fill("55")
    page.locator("#marker-x").press("Tab")
    page.locator("#marker-y").fill("65")
    page.locator("#marker-y").press("Tab")
    page.locator("#active-marker").select_option("23")
    page.locator("#marker-x").fill("185")
    page.locator("#marker-x").press("Tab")
    page.locator("#marker-y").fill("70")
    page.locator("#marker-y").press("Tab")
    download_to(page, "#layout", output/"custom.json")
    cfg = json.loads((output/"custom.json").read_text())
    first, ref, third = cfg["markers"]
    assert cfg["reference_id"] == 23 and ref["center_m"] == [0, 0, 0]
    assert first["center_m"] == [-0.13, 0.005, 0] and first["name"] == "Front left"
    assert first["corners_m"][0] == [-0.155, 0.03, 0] and third["name"] == "Café β"
    download_to(page, "#pdf", output/"together.pdf")
    document = (output/"together.pdf").read_bytes()
    assert b"/Count 1 " in document and b"(Front left) Tj" in document
    assert "name" not in ref and all("label" not in m for m in cfg["markers"])
    expect(page.locator("#sheet svg text").filter(has_text="Front left")).to_have_count(1)
    page.locator("#marker-x").fill("55")
    page.locator("#marker-x").press("Tab")
    expect(page.locator("#pdf")).to_be_disabled()
    page.locator("#auto-arrange").click()
    expect(page.locator("#pdf")).to_be_enabled()
    page.locator("#print-mode").select_option("separate")
    download_to(page, "#pdf", output/"separate.pdf")
    assert b"/Count 3 " in (output/"separate.pdf").read_bytes()
    download_to(page, "#individual-pdf", output/"single.pdf")
    assert b"/Count 1 " in (output/"single.pdf").read_bytes()
    download_to(page, "#layout", output/"single.json")
    single = json.loads((output/"single.json").read_text())
    assert [m["id"] for m in single["markers"]] == [23]
    assert single["reference_id"] == 23
    page.locator("#marker-ids").fill("99999")
    expect(page.locator("#pdf")).to_be_disabled()


def check_quiet_zones(page, url, output):
    page.goto(url + "#markers")
    page.reload()
    page.locator("#marker-ids").fill("0-2")
    page.locator("#size").fill("30")
    page.get_by_text("Position & names", exact=True).click()

    page.locator("#position-endpoint").select_option("centre")

    def place(marker, x, y):
        page.locator("#active-marker").select_option(str(marker))
        for axis, position in [("x", x), ("y", y)]:
            field = page.locator("#marker-" + axis)
            field.fill(str(position))
            field.press("Tab")

    warning = page.locator("#spacing-warning")
    outlines = page.locator(".quiet-outline")
    expect(warning).to_be_hidden()
    # A 30 mm 4x4 marker has six cells across its black square: each cell is 5 mm.
    place(0, 80, 80)
    place(1, 114, 80)
    place(2, 148, 80)
    expect(warning).to_contain_text("IDs 0, 1, 2")
    expect(warning).to_contain_text("5 mm")
    expect(outlines).to_have_count(3)
    widths = page.locator(".quiet-intrusion").evaluate_all("(els) => els.map(el => el.width.baseVal.value)")
    assert widths == [1]*4
    download_to(page, "#pdf", output / "quiet-warning.pdf")
    # The same 4 mm gap clears one cell for a 7x7 tag.
    page.locator("#dictionary").select_option("DICT_7X7_50")
    expect(warning).to_be_hidden()
    page.locator("#dictionary").select_option("DICT_4X4_50")
    place(1, 115, 80)
    place(2, 150, 80)
    expect(warning).to_be_hidden()  # Exactly one shared white cell is sufficient.
    expect(outlines).to_have_count(0)
    # A printed name can enter another marker's quiet zone by itself.
    place(0, 80, 50)
    place(1, 80, 94)
    page.locator("#active-marker").select_option("0")
    page.locator("#marker-name").fill("Board")
    expect(warning).to_contain_text("ID 1")
    expect(warning).to_contain_text("printed name")
    expect(outlines).to_have_count(1)
    page.locator("#marker-name").fill("")
    expect(warning).to_be_hidden()
    place(0, 17, 50)
    expect(warning).to_contain_text("page edge")
    expect(page.locator("#pdf")).to_be_enabled()
    page.locator("#print-mode").select_option("separate")
    expect(warning).to_be_visible()  # The explicit edge position also applies to its own page.
    place(0, 60, 50)
    expect(warning).to_be_hidden()


def check_edge_position(page, url, output):
    page.goto(url + "#markers")
    page.reload()
    page.locator("#size").fill("40")
    page.get_by_text("Position & names", exact=True).click()

    def enter(axis, value):
        field = page.locator("#marker-" + axis)
        field.fill(str(value))
        field.press("Tab")

    page.locator("#position-unit").select_option("in")
    enter("x", 1)
    page.locator("#position-unit").select_option("cm")
    enter("y", 2)
    expect(page.locator("#marker-x")).to_have_value("2.54")
    expect(page.locator("#page-centre")).to_contain_text("X 45.4 mm right, Y 40 mm down")
    download_to(page, "#pdf", output/"edge-a4.pdf")
    pdf = (output/"edge-a4.pdf").read_bytes()
    assert b"(0,0 at corner) Tj" in pdf
    # The A4 black square's left edge is 25.4 mm (72 points), top is 20 mm.
    assert b"0 g 72 425.19685 113.38583 113.38583 re f" in pdf
    expect(page.locator(".page-origin")).to_have_count(1)

    page.locator("#position-corner").select_option("bottom-right")
    expect(page.locator("#marker-x")).to_have_value("23.16")
    expect(page.locator("#marker-y")).to_have_value("15")
    enter("x", 2.54)
    enter("y", 1.5)
    page.locator("#paper").select_option("Letter")
    page.locator("#size").fill("30")
    expect(page.locator("#marker-x")).to_have_value("2.54")
    expect(page.locator("#marker-y")).to_have_value("1.5")
    page.locator("#position-unit").select_option("mm")
    page.locator("#position-endpoint").select_option("centre")
    expect(page.locator("#marker-x")).to_have_value("40.4")
    expect(page.locator("#marker-y")).to_have_value("30")
    page.locator("#position-corner").select_option("top-left")
    expect(page.locator("#marker-x")).to_have_value("239")
    expect(page.locator("#marker-y")).to_have_value("185.9")
    download_to(page, "#layout", output/"edge-letter.json")
    cfg = json.loads((output/"edge-letter.json").read_text())
    assert cfg["page"] == {"size_mm":[279.4,215.9], "origin":"top_left", "x_axis":"right", "y_axis":"down"}
    assert cfg["markers"][0]["page_center_mm"] == [239,185.9]
    assert cfg["markers"][0]["center_m"] == [0,0,0]

    page.locator("#marker-ids").fill("0, 8")
    download_to(page, "#individual-pdf", output/"edge-single.pdf")
    page.locator("#print-mode").select_option("separate")
    expect(page.locator("#marker-x")).to_have_value("239")
    expect(page.locator("#marker-y")).to_have_value("185.9")
    download_to(page, "#pdf", output/"edge-multi.pdf")
    multi = (output/"edge-multi.pdf").read_bytes()
    assert multi.count(b"(0,0 at corner) Tj") == 2
    # Relative to the lower-left PDF origin, the black square starts at (224,15) mm.
    rect = b"0 g 634.96063 42.51969 85.03937 85.03937 re f"
    assert rect in multi and rect in (output/"edge-single.pdf").read_bytes()
    page.locator("#print-origin").uncheck()
    expect(page.locator(".page-origin")).to_have_count(0)
    download_to(page, "#pdf", output/"edge-unmarked.pdf")
    assert b"(0,0 at corner)" not in (output/"edge-unmarked.pdf").read_bytes()


def check(page, url, output):
    page.goto(url)
    expect(page.locator(".brand")).to_have_text("MarkerStudio")
    page.get_by_role("link", name="Python docs").click()
    expect(page.get_by_role("heading", name="Track markers in Python")).to_be_visible()
    expect(page.locator(".source code")).to_contain_text("from markers import MarkerTracker")
    for sample in ("camera.json", "markers.json", "frame.jpg"):
        assert page.request.get(url + "docs/sample/" + sample).ok
    page.get_by_role("link", name="Open workbench").click()
    panels = page.locator(".workspace > .panel").evaluate_all(
        "(els) => els.map(el => el.getBoundingClientRect().bottom)"
    )
    assert abs(panels[0] - panels[1]) < 1
    with page.expect_download() as download:
        page.get_by_role("button", name="Download PDF").click()
    download.value.save_as(output / "board.pdf")
    assert (output / "board.pdf").read_bytes().startswith(b"%PDF-")

    page.get_by_role("navigation").get_by_text("Calibrate camera").click()
    page.locator("#photos").set_input_files(sorted(SAMPLES.glob("board-*.jpg")))
    expect(page.locator("#count")).to_contain_text("8 retained", timeout=90000)
    progress = page.locator("#coverage progress").evaluate_all("(meters) => meters.map(m => m.value)")
    assert len(progress) == 4 and all(0 < value <= 100 for value in progress)
    page.locator("#photos").set_input_files(SAMPLES / "board-01.jpg")
    expect(page.locator("#status")).to_contain_text("too similar")
    assert page.locator("#coverage progress").evaluate_all("(meters) => meters.map(m => m.value)") == progress
    page.get_by_role("button", name="Calculate calibration").click()
    with page.expect_download() as download:
        page.get_by_text("Download camera.json", exact=True).click()
    download.value.save_as(output / "camera.json")
    camera = json.loads((output / "camera.json").read_text())
    assert camera["image_size"] == [960, 720]
    assert camera["views"] == 8
    assert 810 < camera["camera_matrix"][0][0] < 840
    assert camera["rms_px"] < 0.5

    page.get_by_role("navigation").get_by_text("Generate markers").click()
    page.get_by_label("Marker IDs").fill("0-3")
    with page.expect_download() as download:
        page.get_by_text("Download marker config", exact=True).click()
    download.value.save_as(output / "markers.json")
    layout = json.loads((output / "markers.json").read_text())
    assert [marker["id"] for marker in layout["markers"]] == [0, 1, 2, 3]

    page.get_by_role("navigation").get_by_text("Calibrate camera").click()
    page.get_by_role("button", name="Clear captured views").click()
    assert page.locator("#coverage progress").evaluate_all("(meters) => meters.map(m => m.value)") == [0]*4

    # A fresh page exercises the file interchange rather than in-memory state.
    page.goto(url + "#test")
    page.reload()
    page.locator("#import-camera").set_input_files(output / "camera.json")
    expect(page.locator("#loaded")).to_contain_text("Camera calibration loaded")
    page.locator("#import-layout").set_input_files(output / "markers.json")
    expect(page.locator("#loaded")).to_contain_text("4 configured")
    page.locator("#photos").set_input_files(SAMPLES / "markers-01.jpg")
    for marker in range(4):
        expect(page.locator("#caption")).to_contain_text(f"ID {marker}", timeout=90000)
    expect(page.locator("#detail")).to_contain_text("Layout origin")
    assert layout["reference_id"] == 0 and layout["markers"][0]["center_m"] == [0, 0, 0]
    assert 470 < int(page.locator("#detail").inner_text().split()[-2]) < 490
    check_group_drag(page, url, output)
    check_sheet_editor(page, url, output)
    check_quiet_zones(page, url, output)
    check_edge_position(page, url, output)
    check_paper_sizes(page, url, output)
    check_view_selection(page, url, output)


if __name__ == "__main__":
    site = Path(sys.argv[1]).resolve() if len(sys.argv) > 1 else WEB
    with tempfile.TemporaryDirectory() as tmp, sync_playwright() as playwright:
        output = Path(tmp)
        (output / "marker_studio").symlink_to(site, target_is_directory=True)
        handler = partial(SimpleHTTPRequestHandler, directory=tmp)
        with ThreadingHTTPServer(("127.0.0.1", 0), handler) as server:
            Thread(target=server.serve_forever, daemon=True).start()
            browser = playwright.chromium.launch()
            try:
                check(browser.new_page(), f"http://localhost:{server.server_port}/marker_studio/", output)
            finally:
                browser.close()
                server.shutdown()
