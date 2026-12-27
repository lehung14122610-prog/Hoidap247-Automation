"""Optional end-to-end checks. Requires Playwright for Python, Chromium and Pillow."""
import argparse
from base64 import b64encode
from contextlib import contextmanager
import json
import math
import re
from pathlib import Path
import subprocess
from tempfile import TemporaryDirectory
from urllib.parse import urlparse
from xml.etree import ElementTree
from zipfile import ZipFile

from PIL import Image, ImageChops
from playwright.sync_api import sync_playwright, expect

ROOT = Path(__file__).resolve().parents[1]


@contextmanager
def server(port):
    process = subprocess.Popen(
        ["node", "serve.mjs", str(port)], cwd=ROOT, stdout=subprocess.PIPE, text=True
    )
    try:
        line = process.stdout.readline()
        origin = f"http://127.0.0.1:{port}/"
        assert origin in line, "Local Geometry Lab server did not start"
        yield origin
    finally:
        process.terminate()
        process.wait(timeout=10)


def save(page, element_id, path):
    with page.expect_download(timeout=10000) as download:
        page.locator("#" + element_id).click()
    assert download.value.suggested_filename.endswith(path.suffix)
    download.value.save_as(path)


def check_png(path, size):
    with Image.open(path) as image:
        assert image.format == "PNG" and image.size == size
        assert image.convert("RGBA").getchannel("A").getextrema() == (255, 255)
        ink = ImageChops.difference(image.convert("RGB"), Image.new("RGB", size, "white"))
        box = ink.getbbox()
        assert box and (box[2] - box[0]) > 80 and (box[3] - box[1]) > 12


def check_ggb(path, size, space=False, ratio=1):
    with ZipFile(path) as archive:
        assert archive.testzip() is None
        root = ElementTree.fromstring(archive.read("geogebra.xml"))
        assert root.tag == "geogebra" and root.attrib["app"] == "classic"
        elements = root.findall("construction/element")
        assert len(elements) >= 3 or (elements and all(e.get("type") == "curvecartesian" for e in elements))
        if space:
            views = root.findall("gui/perspectives/perspective/views/view")
            assert any(t.get("id") == "512" and t.get("visible") == "true" and
                       int(t.get("size")) == size[0] for t in views)
            assert root.find("euclidianView3D/projection").get("type") == "0"
            assert root.find("euclidianView3D/plate").get("show") == "false"
            assert float(root.find("euclidianView3D/coordSystem").get("scale")) > 0
            assert root.find("construction/element[@type='point3d']") is not None
            font_size = float(root.find("gui/font").get("size"))
            labels = root.findall("construction/element[@type='text']/font")
            assert labels and all(font.get("serif") == "true" and
                                  abs(float(font.get("sizeM")) * font_size - 20 * ratio) < 0.1
                                  for font in labels), (path, font_size, [e.attrib for e in labels])
            for point in root.findall("construction/element[@type='point3d']"):
                if re.fullmatch(r"P[0-9]+", point.get("label")):
                    assert int(point.find("pointSize").get("val")) == ratio * 3, path
            return root.get("version")
        view = root.find("euclidianView")
        dims = view.find("size").attrib
        assert (int(dims["width"]), int(dims["height"])) == size
        coords = view.find("coordSystem").attrib
        scale = float(coords["scale"])
        assert abs(scale - float(coords.get("yscale", scale))) <= 1e-6
        assert all(t.find("font").get("serif") == "true" for t in
                   root.findall("construction/element[@type='text']"))
        return root.get("version")


def test_editor(page, output, requests):
    expect(page.locator("#draft")).to_be_visible()
    expect(page.locator("#review")).to_be_disabled()
    expect(page.locator("#png")).to_be_disabled()
    expect(page.locator("#ggb")).to_be_disabled()
    assert page.locator("#example option").count() == 15
    page.locator("#checks summary").click()
    expect(page.locator("#checkList")).to_contain_text("AH ⟂ BC")
    expect(page.locator("#checkList")).to_contain_text("BM = MC")
    page.locator("#checks summary").click()
    page.locator("#showGuide").click()
    expect(page.locator("#guide")).to_be_visible()
    page.locator("#guide .close").click()
    page.locator("#showPrompt").click()
    expect(page.locator("#copyPrompt")).to_be_enabled()
    assert page.locator("#promptText").input_value().strip() == (ROOT / "BASIC_PROMPT.md").read_text().strip()
    for key, filename in (("system", "SYSTEM_PROMPT.md"), ("route", "ROUTER.md")):
        page.locator("#promptType").select_option(key)
        expect(page.locator("#promptText")).to_have_value((ROOT / filename).read_text())
    save(page, "downloadSubset", output / "compact.schema.json")
    rule = json.loads((output / "compact.schema.json").read_text())
    assert rule["oneOf"][0]["properties"]["template"]["properties"]["kind"]["const"] == "triangle"
    page.locator("#promptType").select_option("mini")
    expect(page.locator("#promptText")).to_have_value(
        (ROOT / "MINI_PROMPT.md").read_text() + "\nĐề mẫu — " +
        page.locator("#exampleText").inner_text() + "\n" +
        json.dumps(json.loads(page.locator("#source").input_value()), separators=(",", ":")) + "\n"
    )
    save(page, "downloadPrompt", output / "prompt.md")
    assert (output / "prompt.md").read_text() == page.locator("#promptText").input_value()
    page.locator("#prompt .close").click()
    save(page, "saveJson", output / "source.json")
    source = page.locator("#source")
    assert json.loads((output / "source.json").read_text()) == json.loads(source.input_value())
    source.fill('{"version":1,"objects":[')
    expect(page.locator("#feedback")).to_contain_text("sai cú pháp")
    expect(page.locator("#render")).to_be_disabled()
    page.locator("#example").select_option(index=1)
    page.locator("#replace button[value=cancel]").click()
    assert source.input_value().endswith("[")
    source.fill('{"version":1,"unsupported":"Mặt xuyến"}')
    expect(page.locator("#empty")).to_have_text("Chưa hỗ trợ phép dựng này")
    expect(page.locator("#feedback")).to_have_text("Mặt xuyến")
    expect(page.locator("#render")).to_be_disabled()
    source.fill('{"version":1,"question":"Thiếu số đo nào?"}')
    expect(page.locator("#feedback")).to_have_text("Thiếu số đo nào?")
    expect(page.locator("#render")).to_be_disabled()
    source.fill('{"version":1,"template":{"kind":"square"},"code":"<img src=x onerror=alert(1)>"}')
    expect(page.locator("#feedback")).to_contain_text("Không hỗ trợ trường")
    assert page.locator("#feedback img").count() == 0
    page.locator("#fileInput").set_input_files(output / "source.json")
    page.locator("#replace button[value=replace]").click()
    expect(page.locator("#draft")).to_be_visible()
    page.locator("#reset").click()
    for key, prefix in (("advanced", "PLANE"), ("graph", "GRAPH"), ("space", "SPACE")):
        page.locator("#family").select_option(key)
        expect(page.locator("#render")).to_be_enabled()
        page.locator("#showPrompt").click()
        page.locator("#promptType").select_option("full")
        expect(page.locator("#promptText")).to_have_value((ROOT / f"{prefix}_PROMPT.md").read_text())
        page.locator("#promptType").select_option("mini")
        expect(page.locator("#copyPrompt")).to_be_enabled()
        assert page.locator("#promptText").input_value().startswith((ROOT / f"{prefix}_MINI.md").read_text())
        save(page, "downloadSubset", output / (key + ".schema.json"))
        page.locator("#prompt .close").click()
    page.locator("#family").select_option("basic")
    for width in [320, 390, 768, 1024, 1440]:
        page.set_viewport_size({"width": width, "height": 960})
        assert page.evaluate("document.documentElement.scrollWidth <= window.innerWidth"), width
    page.screenshot(path=output / "editor.png", full_page=True)
    assert not requests, requests
    print("PASS editor, input validation, local files, prompts, viewport widths", flush=True)


def test_exports(page, output, start=0):
    space = page.locator("#family").input_value() == "space"
    count = page.locator("#example option").count()
    sizes = [(900, 600), (720, 720), (600, 900)]
    for i in range(start,count):
        page.locator("#example").select_option(index=i)
        width, height = sizes[i % len(sizes)]
        k = 2 if i % 2 == 0 else 1
        page.locator("#frameSize").select_option(f"{width}x{height}")
        page.locator("#scale").select_option(str(k))
        expect(page.locator("#review")).not_to_be_checked()
        expect(page.locator("#png")).to_be_disabled()
        page.locator("#render").click()
        expect(page.locator("#loading")).to_be_hidden(timeout=125000)
        message = page.locator("#feedback").inner_text()
        assert page.locator("#review").is_enabled(), message
        assert page.locator("#result").is_visible()
        expect(page.locator("#png")).to_be_disabled()
        expect(page.locator("#ggb")).to_be_disabled()
        page.locator("#review").check()
        out = output / f"sample-{i+1:02}"
        save(page, "png", out.with_suffix(".png"))
        save(page, "ggb", out.with_suffix(".ggb"))
        check_png(out.with_suffix(".png"), (width * k, height * k))
        version = check_ggb(out.with_suffix(".ggb"), (width * k, height * k) if space else (width, height), space, k)
        print("PASS", i + 1, page.locator("#example option:checked").inner_text(), version,
              f"{width*k}x{height*k}", flush=True)
        if i == 0:
            page.locator("#zoom").click()
            expect(page.locator("#inspector")).to_be_visible()
            assert page.locator("#original").evaluate("(img) => img.naturalWidth") == width * k
            page.locator("#inspector .close").click()
            page.screenshot(path=output / "reviewed.png", full_page=True)
            page.locator("#scale").select_option("1")
            expect(page.locator("#review")).not_to_be_checked()
            expect(page.locator("#png")).to_be_disabled()
    page.locator("#source").fill('{"version":1,"objects":[]}')
    expect(page.locator("#result")).to_be_hidden()
    expect(page.locator("#review")).to_be_disabled()
    expect(page.locator("#ggb")).to_be_disabled()
    expect(page.locator("#png")).to_be_disabled()
    print("PASS stale approval discarded after size or data changes", flush=True)
    return count


def test_reopen(page, origin, output, count=15, group="basic"):
    # Open only the files we just produced. Use a fresh applet to test GeoGebra's
    # own decoder independently of the XML checks and of the editor.
    space = group == "space"
    port = urlparse(origin).port
    page.goto(f"http://127.0.0.1:{port+1}/applet.html")
    page.add_script_tag(url="https://www.geogebra.org/apps/deployggb.js")
    page.evaluate("""space => new Promise((resolve,reject) => {
        const timeout = setTimeout(() => reject(Error("GeoGebra load timed out")), 120000);
        new GGBApplet({
            appName:"classic", perspective:space ? "T" : "G", enable3d:space, width:903, height:603, showMenuBar:false,
            showToolBar:false, showAlgebraInput:false, enableRightClick:false, errorDialogsActive:false,
            appletOnLoad(api) { clearTimeout(timeout); window.testApi = api; resolve(true); }
        }, true).inject("drawing");
    })""", space)
    probes = json.loads((ROOT / "tests/graph-values.json").read_text()) if group == "graph" else {}
    regions = json.loads((ROOT / "tests/region-values.json").read_text()) if group == "graph" else {}
    compared = 0
    tested_regions = 0
    tested_parameters = 0
    for i in range(1, count + 1):
        path = output / f"sample-{i:02}.ggb"
        with ZipFile(path) as ggb:
            root = ElementTree.fromstring(ggb.read("geogebra.xml"))
            required = [e.get("label") for e in root.findall("construction/element")]
            points = {e.get("label"): [float(e.find("coords").get(k)) for k in ("x", "y", "z")]
                      for e in root.findall("construction/element[@type='point3d']")
                      if re.fullmatch(r"P[0-9]+", e.get("label")) and e.find("coords") is not None}
        result = page.evaluate("""async ({contents, required, space, points}) => {
            const api = window.testApi;
            await new Promise((resolve,reject) => {
                const timer = setTimeout(() => reject(Error("GeoGebra reload timed out")), 15000);
                api.setBase64(contents, () => { clearTimeout(timer); resolve(); });
            });
            const failed = required.filter(id => !(api.exists(id) && api.isDefined(id)));
            if (space) {
                await api.asyncEvalCommand("SetActiveView(-1)");
                await new Promise(resolve => setTimeout(resolve, 230));
                const xml = new DOMParser().parseFromString(api.getXML(),"text/xml");
                const coords = xml.querySelector("euclidianView3D coordSystem");
                if (!coords || !(+coords.getAttribute("scale") > 0)) throw Error("Missing 3D view");
                for (const [id, [x,y,z]] of Object.entries(points)) {
                    if (!(Math.hypot(api.getXcoord(id)-x, api.getYcoord(id)-y, api.getZcoord(id)-z) < 1e-7)) {
                        failed.push(id + " XYZ");
                    }
                }
                return [failed, 0, 0, api.getPNGBase64(1,false,undefined).length];
            }
            const v = JSON.parse(api.getViewProperties(1));
            return [failed, v.invXscale, v.invYscale, api.getPNGBase64(1,false,undefined).length];
        }""", {"contents": b64encode(path.read_bytes()).decode(), "required": required,
                 "space": space, "points": points})
        if space:
            assert points, path
        assert not result[0] and abs(result[1] - result[2]) < 1e-7 and result[3] > 500, (path, result)
        expected_lengths = {
            ("advanced", 17): ["3 cm", "4 cm", "5 cm"],
            ("advanced", 18): ["5 cm", "6,5 cm"],
            ("space", 23): ["3 m", "4 m", "6 m"],
        }.get((group, i))
        if expected_lengths:
            labels = [e.get("a0").strip('"') for e in root.findall("construction/command[@name='Text']/input")]
            assert sorted(s for s in labels if s[0].isdigit()) == expected_lengths, (group, i, labels)
            print(f"PASS GGB distance labels {expected_lengths}", flush=True)
        if group == "graph" and i in (20,21,22):
            names = page.evaluate("""() => window.testApi.getAllObjectNames().filter(
                id => window.testApi.getObjectType(id) === "curvecartesian")""")
            assert len(names) == 1 and re.fullmatch(r"G[0-9]+", names[0]), names
            values = {
                20: [(0, 4, 0), (math.pi/2, 0, 2), (math.pi, -4, 0)],
                21: [(0, 0, 0), (math.pi/2, math.pi-2, 2), (math.pi, 2*math.pi, 4)],
                22: [(0, 3, 0), (math.pi/3, -1.5, -3*math.sqrt(3)/2), (math.pi/2, 0, 0)],
            }[i]
            for t,x,y in values:
                calls = [f"{axis}({names[0]}({t:.12f}))" for axis in ("x","y")]
                found = page.evaluate("calls => calls.map(s => window.testApi.getValue(s))", calls)
                assert all(math.isclose(a,b,abs_tol=1e-7) for a,b in zip(found,[x,y])), (i,t,found)
                tested_parameters += 2
        if group == "space" and i in (24,25):
            faces = root.findall("construction/command[@name='Polygon']/output")
            assert len(faces) == (8 if i == 24 else 7), (i,len(faces))
            if i == 25:
                obj = faces[-1].get("a0")
                area = page.evaluate("id => window.testApi.getValue(id)", obj)
                assert math.isclose(area, 9, abs_tol=1e-7), (i,area)
            print(f"PASS reopened convex-polyhedron native faces {i}",flush=True)
        if group == "graph" and i in (23,24):
            styles = [int(e.find("pointStyle").get("val")) for e in root.findall("construction/element[@type='point']") if e.find("pointStyle") is not None]
            assert styles.count(2) == (1 if i == 23 else 2), (i,styles)
            print(f"PASS explicit open endpoints on piecewise graph {i}",flush=True)
        if str(i) in regions:
            names = page.evaluate("""() => window.testApi.getAllObjectNames().filter(
                id => window.testApi.getObjectType(id) === "inequality")""")
            assert len(names) == 1 and re.fullmatch(r"G[0-9]+", names[0]), names
            tests = regions[str(i)]
            calls = [f"{names[0]}({x},{y})" for x, y, expected in tests]
            found = page.evaluate("calls => calls.map(s => window.testApi.getValue(s))", calls)
            assert found == [int(t[2]) for t in tests], (i, calls, found)
            tested_regions += len(tests)
        if space and i in (21, 22):
            obj = root.find("construction/command[@name='Ellipse']/output").get("a0")
            assert re.fullmatch(r"G[0-9]+", obj)
            area = page.evaluate("id => window.testApi.getValue('Area(' + id + ')')", obj)
            expected = math.pi * (math.sqrt(20) if i == 21 else 0.8 * math.sqrt(12))
            assert math.isclose(area, expected, abs_tol=1e-7), (i, area, expected)
            print(f"PASS reopened ellipse {i} area {area:.8f}", flush=True)
        # A second, hand-evaluated source of expected values, independent of
        # the parser and the plotted pixel positions. Never evaluate the input text.
        functions = [e.get("label") for e in root.findall("construction/element[@type='function']")]
        if functions:
            assert str(i) in probes and all(re.fullmatch(r"f[0-9]+", name) for name in functions)
            for x, *values in probes[str(i)]:
                calls = [f"{name}({x})" for name in functions]
                answers = page.evaluate("calls => calls.map(s => window.testApi.getValue(s))", calls)
                assert len(answers) == len(values)
                for value, result in zip(values, answers):
                    assert (math.isnan(result) if value is None else
                            math.isclose(value, result, abs_tol=1e-7)), (i, x, value, result)
                    compared += 1
    if group == "graph":
        assert tested_parameters == 18
        print("PASS 18 independent parametric coordinate probes on reopened curves",flush=True)
    if regions:
        assert tested_regions == sum(len(values) for values in regions.values())
        print(f"PASS {tested_regions} inside, outside and boundary probes on reopened inequalities", flush=True)
    if probes:
        assert compared >= 30
        print(f"PASS {compared} numeric and domain probes on reopened functions", flush=True)
    mode = "XYZ verified" if space else "equal scales"
    print(f"PASS {count} .ggb files re-opened with all objects defined and {mode}", flush=True)


def run(browser, origin, output, offline, group="basic"):
    page = browser.new_page(viewport={"width": 1440, "height": 960})
    page.set_default_timeout(7500)
    errors, external = [], []
    page.on("pageerror", lambda error: errors.append(str(error)))
    page.on("request", lambda req: external.append((req.method, req.url))
            if urlparse(req.url).scheme in ("http", "https") and
            urlparse(req.url).hostname != "127.0.0.1" else None)
    page.goto(origin)
    test_editor(page, output, external)
    if not offline:
        page.locator("#family").select_option(group)
        count = test_exports(page, output)
        assert count >= 1
        test_reopen(page, origin, output, count, group)
        assert external
        for method, url in external:
            assert method == "GET" and url.startswith("https://www.geogebra.org/apps/"), (method, url)
        page.goto(origin)
        if group == "space":
            # Simulate a missing WebGL context in newly created applet frames.
            # No remote code should be requested when the preflight check fails.
            page.add_init_script("""
                const get = HTMLCanvasElement.prototype.getContext;
                HTMLCanvasElement.prototype.getContext = function(type, ...rest) {
                  return type === "webgl" ? null : get.call(this, type, ...rest);
                };
            """)
            before = len(external)
            page.locator("#family").select_option("space")
            page.locator("#render").click()
            expect(page.locator("#feedback")).to_contain_text("cần WebGL")
            expect(page.locator("#draft")).to_be_visible()
            expect(page.locator("#review")).to_be_disabled()
            expect(page.locator("#png")).to_be_disabled()
            expect(page.locator("#ggb")).to_be_disabled()
            assert len(external) == before
            print("PASS simulated missing WebGL locks 3D downloads before loading GeoGebra", flush=True)
            page.locator("#family").select_option("basic")
    page.route("https://www.geogebra.org/apps/**", lambda route: route.abort())
    page.locator("#render").click()
    expect(page.locator("#feedback")).to_contain_text("Không tải được")
    expect(page.locator("#draft")).to_be_visible()
    expect(page.locator("#review")).to_be_disabled()
    expect(page.locator("#png")).to_be_disabled()
    expect(page.locator("#ggb")).to_be_disabled()
    assert not errors, errors
    print("PASS offline failure keeps draft and locks downloads", flush=True)
    page.close()


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--browser", help="Optional path to a Chromium executable")
    parser.add_argument("--offline", action="store_true", help="Skip real GeoGebra integration")
    parser.add_argument("--port", type=int, default=4173)
    parser.add_argument("--group", default="basic", help="Test all exports in a catalog group")
    parser.add_argument("--output", type=Path, help="Keep test images and .ggb files here")
    args = parser.parse_args()
    with TemporaryDirectory() as tmp, server(args.port) as origin, sync_playwright() as pw:
        output = args.output or Path(tmp)
        output.mkdir(parents=True, exist_ok=True)
        browser = pw.chromium.launch(headless=True, executable_path=args.browser)
        try:
            run(browser, origin, output, args.offline, args.group)
        finally:
            browser.close()


if __name__ == "__main__":
    main()
