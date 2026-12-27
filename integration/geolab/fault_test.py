"""Offline UI failures. Fake renderer replies exercise the editor, never the user's applet."""
import json
from base64 import b64encode
from pathlib import Path
from zipfile import ZipFile

from playwright.sync_api import expect

HERE = Path(__file__).resolve().parent
LOADER = "https://www.geogebra.org/apps/deployggb.js"


def locked(page):
    for action in ("review", "png", "ggb"):
        expect(page.locator("#" + action)).to_be_disabled()
    expect(page.locator("#review")).not_to_be_checked()
    expect(page.locator("#result")).to_be_hidden()


def weak_inputs(page):
    cases = json.loads((HERE / "weak-inputs.json").read_text(encoding="utf-8"))
    feedback, render = page.locator("#feedback"), page.locator("#render")
    for row in cases:
        page.locator("#source").fill(row["raw"])
        expect(feedback).not_to_have_text("Đang kiểm tra…")
        valid = row["editor"] == "OK"
        expected = "success" if valid else "info" if row["editor"] in {"CLARIFY", "UNSUPPORTED"} else "error"
        expect(feedback).to_have_attribute("data-kind", expected)
        assert render.is_enabled() == valid, row["name"]
        assert page.locator("#draft").is_visible() == valid, row["name"]
        expect(page.locator("#feedback *, #warnings img, #checkList img, iframe")).to_have_count(0)
        if row["name"] == "literal-warning":
            expect(feedback).to_contain_text("<img src=x onerror=alert(1)>")
        locked(page)
    print(f"PASS {len(cases)} synthetic inputs through packaged UI; literal text and no automatic render", flush=True)


# Simulate only the isolated renderer endpoint. No side-loaded applet or
# executable code from an input, and no change to the production policy.
REPLY = """<!doctype html><meta charset="utf-8"><body><script>
const fixture = "REPLY_MODE";
window.addEventListener("message", event => {
    if (event.source !== parent || event.data?.hello !== "geolab-render-v1" || event.ports.length !== 1) return;
    const channel = event.ports[0];
    channel.onmessage = ({data}) => {
        const {plan, scale} = data;
        const limited = Object.keys(data).sort().join(",") === "plan,scale" &&
            Object.keys(plan).sort().join(",") === "axes,family,grid,items,view" &&
            plan.items.every(item => !Object.hasOwn(item, "command")) && !document.referrer;
        if (!limited) return channel.postMessage({error:"unexpected plan"});
        document.body.dataset.received = "yes";
        if (fixture === "stall") return;
        if (fixture === "message") return channel.postMessage({error:"<img src=x onerror=alert(2)>"});
        if (fixture === "bad-png") return channel.postMessage({png:"YWJj", version:"fixture"});
        const canvas = document.createElement("canvas");
        canvas.width = plan.view.w * scale + (fixture === "size" ? 1 : 0);
        canvas.height = plan.view.h * scale;
        const ctx = canvas.getContext("2d");
        ctx.fillStyle = "white";
        ctx.fillRect(0, 0, canvas.width, canvas.height);
        if (fixture !== "blank") {
            ctx.fillStyle = "black";
            ctx.fillRect(50, 50, 50, 50);
        }
        channel.postMessage({png:canvas.toDataURL("image/png").split(",")[1], ggb:"YWJj", version:"fixture"});
    };
    channel.postMessage({ready:fixture === "protocol" ? "wrong" : "geolab-render-v1"});
}, {once:true});
</script>"""


def fake_renderer(page, url, mode):
    assert mode in {"stall", "message", "bad-png", "size", "blank", "protocol", "partial", "reference", "curve", "stale-curve"}
    page.unroute(url)
    response = REPLY.replace("REPLY_MODE", mode)
    if mode in {"reference", "curve", "stale-curve"}:
        # Actual bundled archives with a separate snapshot of the live definitions.
        name = "duong-cao" if mode == "reference" else "mien-to"
        path = HERE.parents[1] / "geometry-lab-v2/samples" / (name + ".ggb")
        encoded = b64encode(path.read_bytes()).decode("ascii")
        with ZipFile(path) as archive:
            snapshot = archive.read("geogebra.xml").decode("utf-8")
        if mode == "stale-curve":
            assert snapshot.count("f3(x) = x^(2)") == 1
            snapshot = snapshot.replace("f3(x) = x^(2)", "f3(x) = x^(2) / 2 + 2")
        stamp = page.evaluate("""async text => {
            const checks = await import('./file-checks.mjs');
            return checks.definitionStamp(text);
        }""", snapshot)
        assert len(stamp) == 64 and all(c in "0123456789abcdef" for c in stamp)
        response = response.replace('ggb:"YWJj"', 'ggb:"' + encoded + '",stamp:"' + stamp + '"')
    page.route(url, lambda route: route.fulfill(content_type="text/html", body=response))


def verify_faults(open_page, routes, frame):
    url = frame + "applet.html"
    previous = len(routes.assets)
    page = open_page()
    sent, downloaded = [], []
    page.on("request", lambda req: sent.append(req.url) if req.url == url else None)
    page.on("download", lambda download: downloaded.append(download.suggested_filename))
    weak_inputs(page)
    assert not sent and not downloaded
    page.close()

    page = open_page()
    page.on("download", lambda download: downloaded.append(download.suggested_filename))
    feedback, render = page.locator("#feedback"), page.locator("#render")
    # Keep the genuine frame and its handshake. Simulate an offline CDN only.
    attempts = []

    def offline(route):
        attempts.append(route.request.url)
        route.abort("internetdisconnected")

    page.route(LOADER, offline)
    render.click()
    expect(feedback).to_contain_text("Không tải được thư viện GeoGebra")
    assert attempts == [LOADER]
    locked(page)
    expect(render).to_be_enabled()
    expect(page.locator("#draft")).to_be_visible()
    page.add_init_script("""
        const get = HTMLCanvasElement.prototype.getContext;
        HTMLCanvasElement.prototype.getContext = function(type, ...args) {
            return type === 'webgl' ? null : get.call(this, type, ...args);
        };""")
    page.locator("#family").select_option("space")
    render.click()
    expect(feedback).to_contain_text("cần WebGL")
    locked(page)
    assert attempts == [LOADER]
    page.locator("#family").select_option("basic")
    print("PASS offline CDN and missing WebGL leave the draft editable, nothing exported", flush=True)
    page.unroute(LOADER)
    # An incomplete test API makes renderPlan fail after the applet started.
    # Even on this path the applet has to be explicitly released once.
    stub = """window.GGBApplet = class {
        constructor(options) { this.options = options; }
        inject() { this.options.appletOnLoad({remove() {console.info('fixture released');}}); }
    };"""
    page.route(LOADER, lambda r: r.fulfill(content_type="text/javascript", body=stub,
                                         headers={"access-control-allow-origin": "*"}))
    with page.expect_console_message(predicate=lambda m: m.text == "fixture released", timeout=9000):
        render.click()
    expect(feedback).to_contain_text("Thiếu API")
    locked(page)
    page.unroute(LOADER)
    print("PASS incomplete applet API is released after a render failure", flush=True)

    # Advance only the test browser's clock after a real MessageChannel exchange.
    page.clock.install()
    fake_renderer(page, url, "stall")
    received = page.frame_locator("iframe").locator("body")
    for action in ("cancel", "edit", "timeout"):
        render.click()
        expect(received).to_have_attribute("data-received", "yes")
        expect(page.locator("iframe")).to_have_attribute("sandbox", "allow-scripts allow-same-origin")
        expect(page.locator("iframe")).to_have_attribute("referrerpolicy", "no-referrer")
        if action == "cancel":
            page.locator("#cancel").click()
            expect(feedback).to_contain_text("Đã hủy")
        elif action == "edit":
            page.locator("#source").fill('{"version":1,"template":{"kind":"square","side":7}}')
            expect(feedback).to_contain_text("Dữ liệu hợp lệ")
        else:
            page.clock.fast_forward(121000)
            expect(feedback).to_contain_text("GeoGebra chưa phản hồi")
        expect(page.locator("iframe")).to_have_count(0)
        locked(page)
        expect(page.locator("#draft")).to_be_visible()
        expect(render).to_be_enabled()
    print("PASS cancel, edit, 120 s render deadline, typed channel and iframe cleanup", flush=True)

    for mode, text in [("protocol", "không tương thích"), ("message", "<img src=x onerror=alert(2)>"),
                       ("bad-png", "định dạng"), ("size", "kích thước"), ("blank", "ảnh trống")]:
        fake_renderer(page, url, mode)
        render.click()
        expect(feedback).to_contain_text(text)
        expect(feedback).to_have_attribute("data-kind", "error")
        expect(page.locator("#feedback *, iframe")).to_have_count(0)
        expect(page.locator("#draft")).to_be_visible()
        locked(page)
    # Verify the same blank-output guard for both other perspectives.
    for spec in [
        '{"version":1,"family":"graph","objects":[{"type":"function","id":"f","expr":"x"}]}',
        '{"version":1,"family":"space","template":{"kind":"cube","side":3}}',
    ]:
        page.locator("#source").fill(spec)
        expect(render).to_be_enabled()
        render.click()
        expect(feedback).to_contain_text("ảnh trống")
        locked(page)
    page.locator("#source").fill('{"version":1,"template":{"kind":"square","side":7}}')
    expect(render).to_be_enabled()
    fake_renderer(page, url, "partial")
    render.click()
    expect(page.locator("#review")).to_be_enabled()
    expect(page.locator("#warnings")).to_contain_text("Không xác minh được tệp .ggb")
    expect(page.locator("#png")).to_be_disabled()
    page.locator("#review").check()
    expect(page.locator("#png")).to_be_enabled()
    expect(page.locator("#ggb")).to_be_disabled()
    page.locator("#scale").select_option("1")
    locked(page)
    assert not downloaded and len(routes.assets) == previous
    fake_renderer(page, url, "reference")
    ref = json.loads((HERE.parents[1] / "geometry-lab-v2/samples/duong-cao.json").read_text(encoding="utf-8"))
    page.locator("#frameSize").select_option("900x600")
    for stale in (False, True):
        if stale:
            ref["template"]["height"] = 9
        page.locator("#source").fill(json.dumps(ref))
        expect(render).to_be_enabled()
        render.click()
        expect(page.locator("#review")).to_be_enabled()
        expect(page.locator("#ggb")).to_be_disabled()
        page.locator("#review").check()
        assert page.locator("#ggb").is_enabled() == (not stale)
        if stale:
            expect(page.locator("#warnings")).to_contain_text("Không xác minh được tệp .ggb")
    assert not downloaded and len(routes.assets) == previous
    print("PASS matching native GGB accepted, same IDs with changed height rejected", flush=True)
    graph = json.loads((HERE.parents[1] / "geometry-lab-v2/samples/mien-to.json").read_text(encoding="utf-8"))
    for stale in (False, True):
        if stale:
            # Both parabolas meet y=4 at exactly (-2,4) and (2,4).
            graph["objects"][0]["expr"] = "x^2/2+2"
        fake_renderer(page, url, "stale-curve" if stale else "curve")
        page.locator("#source").fill(json.dumps(graph))
        expect(render).to_be_enabled()
        render.click()
        expect(page.locator("#review")).to_be_enabled()
        expect(page.locator("#ggb")).to_be_disabled()
        page.locator("#review").check()
        expect(page.locator("#png")).to_be_enabled()
        assert page.locator("#ggb").is_enabled() == (not stale)
        if stale:
            expect(page.locator("#warnings")).to_contain_text("Không xác minh được tệp .ggb")
    assert not downloaded and len(routes.assets) == previous
    print("PASS native curve snapshot matches, changed formula with identical points disables GGB", flush=True)
    page.close()
    print("PASS wrong protocol, literal error, malformed, mis-sized and blank PNG; PNG-only review with broken GGB",
          flush=True)


def site_faults(page, verify, sample):
    """Exercise the manual panel against local responses, without any credentials."""
    check = page.locator("#geoManualCheck")
    save = page.locator("#geoManualDownload")
    status = page.locator("#geoManualResult")
    page.locator("#geoManualSource").fill(sample)
    page.clock.install()
    page.locator("#defer").check()
    check.click()
    expect(page.locator("#release")).to_be_visible()
    page.clock.fast_forward(16000)
    expect(status).to_contain_text("Hết thời gian kiểm tra")
    expect(save).to_be_disabled()
    expect(check).to_be_enabled()
    page.locator("#release").click()
    expect(page.locator("#release")).to_be_hidden()
    expect(status).to_contain_text("Hết thời gian kiểm tra")
    expect(save).to_be_disabled()
    print("PASS staff 15 s timeout discards late results", flush=True)

    check.click()
    expect(page.locator("#release")).to_be_visible()
    page.locator("#logout").click()
    page.locator("#release").click()
    expect(page.locator("#release")).to_be_hidden()
    expect(check).to_be_enabled()
    expect(save).to_be_disabled()
    expect(status).to_contain_text("đăng nhập lại")
    check.click()
    expect(status).to_contain_text("đăng nhập lại")
    page.locator("#login").click()
    # The bridge can finish reading a response before logout. A subsequent login
    # must not make that stale response eligible for a download again.
    area = page.locator("#geoManualSource")
    alternate = '{"version":1,"mode":"measured","template":{"kind":"square","side":13}}'
    area.fill(alternate)
    check.click()
    expect(page.locator("#release")).to_be_visible()
    page.locator("#logout").click()
    page.locator("#login").click()
    page.locator("#release").click()
    expect(page.locator("#release")).to_be_hidden()
    expect(save).to_be_disabled()
    expect(check).to_be_enabled()
    expect(area).not_to_have_value(alternate)
    page.locator("#defer").uncheck()
    area.fill(alternate)
    check.click()
    expect(save).to_be_enabled()
    page.locator("#logout").click()
    page.locator("#login").click()
    expect(save).to_be_disabled()
    expect(area).not_to_have_value(alternate)
    # A host with an explicit logout event can also clear unsubmitted data.
    area.fill(alternate)
    page.evaluate("window.dispatchEvent(new Event('admin:logout'))")
    expect(area).not_to_have_value(alternate)
    expect(save).to_be_disabled()
    # The same legacy bridge can be re-used after a silent logout. A draft
    # that has never been submitted must be private too.
    area.fill(alternate)
    page.locator("#logout").click()
    page.locator("#login").click()
    expect(area).to_have_value(sample)
    expect(save).to_be_disabled()
    print("PASS silent logout and re-authentication clear unsubmitted text", flush=True)
    area.fill(sample)
    print("PASS account transition discards pending and already approved documents, explicit logout clears input", flush=True)

    valid = {"ok": True, "version": 1, "mode": "measured", "family": "geometry", "frame": [900, 600],
             "points": 4, "marks": 3, "checks": 0, "assumptions": 0, "warnings": 0}
    invalid = "Không kiểm tra được"
    literal = "<img src=x onerror=alert(3)>"
    for code, data, expected in [
        (0, None, invalid), (401, {}, "quyền"), (403, {}, "quyền"), (413, {}, "40.000"),
        (408, {"error": literal}, "Hết thời gian nhận dữ liệu"),
        (422, {"error": literal}, "dữ kiện"), (429, {}, "chờ một phút"), (500, {"error": literal}, invalid),
        (200, {"ok": True, "family": literal}, invalid),
        (200, {**valid, "family": ["geometry"]}, invalid),
        (200, {**valid, "mode": ["measured"]}, invalid),
        (200, {**valid, "commands": [literal]}, invalid),
        (200, {**valid, "points": -1}, invalid),
        (200, {**valid, "frame": [1, 1]}, invalid),
    ]:
        seen = []
        area.fill(alternate)

        def response(route):
            request = route.request
            assert request.method == "POST" and request.post_data == alternate
            seen.append(request.url)
            if code:
                route.fulfill(status=code, json=data)
            else:
                route.abort("internetdisconnected")

        page.route(verify, response)
        check.click()
        expect(check).to_be_enabled()
        assert seen == [verify], (code, seen)
        expect(status).to_contain_text(expected)
        expect(save).to_be_disabled()
        expect(page.locator("#geoManualResult *")).to_have_count(0)
        assert literal not in status.inner_text()
        expect(area).to_have_value(sample if code in (401, 403) else alternate)
        page.unroute(verify, response)
    area.fill(sample)
    check.click()
    expect(status).to_contain_text("4 điểm")
    expect(save).to_be_enabled()
    page.locator("#logout").click()
    save.click()
    expect(save).to_be_disabled()
    print("PASS staff logout, offline, 401/403/408/413/422/429/500 and malformed 200, successful retry", flush=True)
