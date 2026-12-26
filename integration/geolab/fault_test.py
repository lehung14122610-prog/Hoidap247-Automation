"""Offline UI failures. Fake renderer replies exercise the editor, never the user's applet."""
import json
from pathlib import Path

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
    assert mode in {"stall", "message", "bad-png", "size", "blank", "protocol", "partial"}
    page.unroute(url)
    page.route(url, lambda route: route.fulfill(content_type="text/html", body=REPLY.replace("REPLY_MODE", mode)))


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
    page.close()
    print("PASS wrong protocol, literal error, malformed, mis-sized and blank PNG; PNG-only review with broken GGB",
          flush=True)
