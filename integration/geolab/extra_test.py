"""Exercise diagrams outside the example catalog, including native reopen."""
from base64 import b64encode
import json
import re
import subprocess
from time import monotonic
from xml.etree import ElementTree
from zipfile import ZipFile

from PIL import Image
from playwright.sync_api import expect


def cases(root, precision=False):
    js = """
import {extraCases} from './integration/geolab/cases.mjs';
import {precisionCases} from './integration/geolab/precision-cases.mjs';
import {prepareManual} from './geometry-lab-v2/manual.mjs';
for (const c of process.argv[1] === "precision" ? precisionCases : extraCases) {
    const plan = prepareManual(JSON.stringify(c.spec));
    const measures = plan.items.filter(o => o.quantity !== undefined)
        .map(({id, type, quantity}) => [id, type, quantity]);
    console.log(JSON.stringify({...c, ids: plan.pointIds, measures}));
}
"""
    group = "precision" if precision else "extra"
    result = subprocess.check_output(["node", "--input-type=module", "-e", js, group], cwd=root, text=True)
    return [json.loads(line) for line in result.splitlines()]


def reopen(context, frame, jobs, space):
    page = context.new_page()
    page.goto(frame + "applet.html")
    page.add_script_tag(url="https://www.geogebra.org/apps/deployggb.js")
    page.evaluate("""space => new Promise((ok, fail) => {
        const timer = setTimeout(() => fail(Error("Applet timeout")), 90000);
        new GGBApplet({
            appName:"classic", perspective:space ? "T" : "G", enable3d:space, width:903, height:603,
            showMenuBar:false, showToolBar:false, enableRightClick:false, errorDialogsActive:false,
            appletOnLoad(api) { clearTimeout(timer); window.testApi = api; ok(true); }
        }, true).inject("drawing");
    })""", space)
    for fixture, ggb in jobs:
        with ZipFile(ggb) as z:
            xml = ElementTree.fromstring(z.read("geogebra.xml"))
            labels = [item.get("label") for item in xml.findall("construction/element")]
        known = {fixture["ids"][k]: coords for k, coords in fixture["points"].items()}
        assert all(re.fullmatch(r"P[1-9]\d*", label) for label in known)
        measures = fixture["measures"]
        assert all(re.fullmatch(r"G[1-9]\d*", item[0]) for item in measures)
        faults = page.evaluate("""async ({data, labels, known, measures, space}) => {
            const api = window.testApi;
            await new Promise((ok, fail) => {
                const timer = setTimeout(() => fail(Error("Project timeout")), 18000);
                api.setBase64(data, () => {clearTimeout(timer); ok();});
            });
            if (space) await api.asyncEvalCommand("SetActiveView(-1)");
            const failed = labels.filter(id => !api.exists(id) || !api.isDefined(id));
            for (const [id, target] of Object.entries(known)) {
                const got = [api.getXcoord(id), api.getYcoord(id)];
                if (space) got.push(api.getZcoord(id));
                if (got.length !== target.length || got.some((n, i) => !(Math.abs(n-target[i]) < 1e-7))) failed.push(id);
            }
            for (const [id, type, target] of measures) {
                const actual = api.getValue(type === "ellipse" ? "Area(" + id + ")" : id);
                if (!(target > 0 && Number.isFinite(actual) && Math.abs(actual-target) <= target*1e-7))
                    failed.push([id, target, actual]);
            }
            if (!(api.getPNGBase64(1, false, undefined).length > 500)) failed.push("empty-render");
            return failed;
        }""", {"data": b64encode(ggb.read_bytes()).decode(), "labels": labels, "known": known,
                 "measures": measures, "space": space})
        assert not faults, (fixture["name"], faults)
        print("PASS native reopen", fixture["name"], len(labels), "objects", len(measures), "measures", flush=True)
    page.close()


def check_edge_image(png, ggb):
    # Verify the rendered ink, not only the planner's bounding rectangles.
    # This fixture's only curve is y=x+2, above this strip near the origin.
    with ZipFile(ggb) as z:
        xml = ElementTree.fromstring(z.read("geogebra.xml"))
        coords = xml.find("euclidianView/coordSystem")
        x0, y0 = (round(float(coords.get(k))) for k in ("xZero", "yZero"))
    with Image.open(png) as image:
        assert image.size == (600, 900) and x0 >= 37 and image.height - y0 >= 26
        def columns(a, b):
            return sum(any(min(image.getpixel((x, y))[:3]) < 190 for y in range(a, b))
                       for x in range(x0 + 8, x0 + 320))
        # The wide label must sit above the horizontal axis. Only sparse
        # numerical ticks are allowed in the lower band.
        assert columns(y0 - 48, y0 - 5) > 165
        assert columns(y0 + 4, y0 + 25) < 60
    print("PASS native edge label clear of tick strip", x0, y0, flush=True)


def verify_extra(context, page, suite, root, frame, folder, precision=False):
    folder.mkdir()
    data = cases(root, precision)
    assert len(data) == (8 if precision else 12)
    assert len({item["name"] for item in data}) == len(data)
    jobs = {False: [], True: []}
    for i, fixture in enumerate(data):
        name = fixture["name"]
        assert re.fullmatch(r"[a-z0-9-]+", name)
        space = fixture["spec"]["family"] == "space"
        size = (600, 900) if name == "edge-label" else [(900, 600), (720, 720), (600, 900)][i % 3]
        ratio = 2 if i % 3 == 0 else 1
        page.locator("#frameSize").select_option("%dx%d" % size)
        page.locator("#scale").select_option(str(ratio))
        page.locator("#source").fill(json.dumps(fixture["spec"], ensure_ascii=False))
        expect(page.locator("#render")).to_be_enabled()
        expect(page.locator("#review")).to_be_disabled()
        started = monotonic()
        page.locator("#render").click()
        expect(page.locator("#loading")).to_be_hidden(timeout=125000)
        assert page.locator("#review").is_enabled(), (name, page.locator("#feedback").inner_text())
        expect(page.locator("#result")).to_be_visible()
        if precision:
            warning = page.locator("#warnings").inner_text()
            close = name in {"secant-left", "outer-secants", "inner-secants", "sphere-first"}
            assert ("Giao điểm X và nghiệm còn lại" in warning) == close, (name, warning)
        for kind in ("png", "ggb"):
            expect(page.locator("#" + kind)).to_be_disabled()
        page.locator("#review").check()
        assert page.locator("#ggb").is_enabled(), (name, page.locator("#warnings").inner_text())
        png = folder / (name + ".png")
        ggb = folder / (name + ".ggb")
        suite.save(page, "png", png)
        suite.save(page, "ggb", ggb)
        physical = tuple(n * ratio for n in size)
        suite.check_png(png, physical)
        version = suite.check_ggb(ggb, physical if space else size, space, ratio)
        if name == "edge-label":
            check_edge_image(png, ggb)
        jobs[space].append((fixture, ggb))
        print("PASS unseen export", name, version, physical, f"{monotonic()-started:.2f}s", flush=True)
    page.close()
    for space, batch in jobs.items():
        reopen(context, frame, batch, space)
