"""Local end-to-end checks for bootstrap → staff validator → manual file import."""
import subprocess
from playwright.sync_api import expect

SITE = "http://127.0.0.1:4175/"
VERIFY = SITE + "api/v2/admin/geometry/validate"


def verify_site(context, work, root, suite, origin, render, faults=False, esbuild=None):
    cmd = ["node", "integration/geolab/site-fixture.mjs"]
    if esbuild:
        cmd.extend(["--esbuild", str(esbuild.resolve())])
    process = subprocess.Popen(cmd, cwd=root,
                               stdout=subprocess.PIPE, text=True)
    try:
        assert SITE in process.stdout.readline()
        page = context.new_page()
        requests, scripts = [], []

        def allow_site(route):
            request = route.request
            if request.method == "GET" and request.url.startswith(SITE):
                if request.url.endswith(".mjs"):
                    scripts.append(request.url)
                return route.continue_()
            if request.method == "POST" and request.url == VERIFY:
                assert request.headers.get("content-type") == "application/json"
                assert "authorization" not in request.headers and "cookie" not in request.headers
                requests.append(request.post_data)
                return route.continue_()
            return route.abort()

        page.route(SITE + "**", allow_site)
        page.goto(SITE)
        if esbuild:
            assert scripts == [SITE + "site-demo.mjs"], scripts
            print("PASS staff UI uses a single staged bundle and bundled Worker", flush=True)
        expect(page.locator("#geoManualSource")).to_have_count(0)
        page.locator("#login").click()
        area = page.locator("#geoManualSource")
        check = page.locator("#geoManualCheck")
        save = page.locator("#geoManualDownload")
        status = page.locator("#geoManualResult")
        expect(area).to_be_visible()
        expect(save).to_be_disabled()
        expect(page.locator("#geoSandboxRunBtn")).to_have_count(0)
        expect(page.locator("#geoConfigSaveStatus")).to_have_text("Đã lưu")
        expect(page.locator("#preserve")).to_have_text("Thiết lập bên cạnh")
        sample = area.input_value()
        area.fill("[]" * 22000)
        check.click()
        expect(status).to_contain_text("40.000")
        assert not requests
        for bad in ('{"version":1,"commands":["<img src=x onerror=alert(1)>"]}',
                    '{"version":1,"version":1,"template":{"kind":"square","side":4}}'):
            area.fill(bad)
            check.click()
            expect(status).to_contain_text("sai cấu trúc")
            expect(save).to_be_disabled()
            assert requests[-1] == bad
        assert page.locator("#manual img").count() == 0
        expect(area).to_have_value(bad)  # Ordinary validation errors preserve the draft.
        initial_control = check.element_handle()
        page.locator("#login").click()
        # A repeated login can indicate a different user on the very same
        # bridge. Keep the panel, but clear raw JSON and any previous verdict.
        expect(area).to_have_value(sample)
        expect(status).to_contain_text("Đã xác thực lại")
        expect(save).to_be_disabled()
        expect(check).to_have_count(1)
        assert initial_control.evaluate("button => button === document.getElementById('geoManualCheck')")
        assert len(requests) == 2

        page.locator("#defer").check()
        area.fill(sample)
        check.click()
        expect(page.locator("#release")).to_be_visible()
        area.fill("{}")
        page.locator("#release").click()
        expect(page.locator("#release")).to_be_hidden()
        expect(save).to_be_disabled()
        expect(status).to_contain_text("chưa được kiểm tra")
        page.locator("#defer").uncheck()
        area.fill(sample)
        check.click()
        expect(status).to_contain_text("4 điểm")
        expect(save).to_be_enabled()
        assert requests == [requests[0], bad, sample, sample]
        doc = work / "verified.json"
        suite.save(page, "geoManualDownload", doc)
        assert doc.read_text() == sample
        area.fill('{"version":1}')
        expect(save).to_be_disabled()
        with context.expect_page() as opened:
            page.locator("#geoManualOpen").click()
        editor = opened.value
        expect(editor).to_have_url(origin)
        editor.wait_for_load_state("load")
        expect(editor.locator("#example option")).to_have_count(15)
        expect(editor.locator("#draft")).to_be_visible()
        assert editor.evaluate("window.opener === null && document.referrer === ''")
        editor.locator("#fileInput").set_input_files(doc)
        expect(editor.locator("#source")).to_have_value(sample)
        expect(editor.locator("#render")).to_be_enabled()
        expect(editor.locator("#png")).to_be_disabled()
        assert len(requests) == 4
        print("PASS authenticated fixture mount, no automatic POST, stale reply rejected, exact JSON handoff", flush=True)
        if render:
            editor.locator("#frameSize").select_option("900x600")
            editor.locator("#scale").select_option("1")
            editor.locator("#render").click()
            expect(editor.locator("#review")).to_be_enabled(timeout=125000)
            expect(editor.locator("#png")).to_be_disabled()
            expect(editor.locator("#ggb")).to_be_disabled()
            editor.locator("#review").check()
            suite.save(editor, "png", work / "sample-01.png")
            suite.save(editor, "ggb", work / "sample-01.ggb")
            suite.check_png(work / "sample-01.png", (900, 600))
            suite.check_ggb(work / "sample-01.ggb", (900, 600))
            suite.test_reopen(editor, origin, work, 1)
            print("PASS staff fixture → validated square → manual approval → PNG/GGB", flush=True)
        editor.close()
        if faults:
            from fault_test import site_faults
            site_faults(page, VERIFY, sample)
        page.close()
    finally:
        process.terminate()
        process.wait(timeout=10)
