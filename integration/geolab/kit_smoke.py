"""Local-only smoke for an independently trusted internal ZIP. Never installs an extension.

Requires Python 3.11+, Playwright and a local Chromium headless-shell. Pass a SHA-256
from the reviewed handoff or a trusted local build, not from an unknown archive.
Only the HTTP helper is used. All third-party asset requests fail locally.
"""
import argparse
import hashlib
import json
import os
from pathlib import Path
import re
from subprocess import PIPE, STDOUT, Popen, run
from tempfile import TemporaryDirectory
from threading import Event, Thread
from urllib.parse import urlsplit
from zipfile import ZipFile

from playwright.sync_api import expect, sync_playwright

ROOT = "GeoLab-Manual-v2.1.0-test.2"
EDITOR = "http://127.0.0.1:4173/"
FRAME = "http://127.0.0.1:4174/"
LOADER = "https://www.geogebra.org/apps/deployggb.js"


def unpack(archive, expected, dest):
    if not re.fullmatch(r"[0-9a-fA-F]{64}", expected) or not archive.is_file() or archive.stat().st_size > 12 * 1024**2:
        raise ValueError("Expected a bounded ZIP and a trusted SHA-256")
    with archive.open("rb") as stream:
        if hashlib.file_digest(stream, "sha256").hexdigest() != expected.lower():
            raise ValueError("SHA-256 mismatch")
        with ZipFile(stream) as z:
            names = set()
            if not (1 <= len(z.infolist()) <= 192):
                raise ValueError("Invalid count")
            for i in z.infolist():
                parts = i.filename.split("/")
                if (parts[0] != ROOT or not 2 <= len(parts) <= 5 or i.filename.lower() in names or
                        not all(re.fullmatch(r"[a-zA-Z0-9][a-zA-Z0-9._-]*", p) and not p.endswith(".") for p in parts)
                        or i.file_size > 2 * 1024**2 or i.compress_type or i.flag_bits != 0x800 or
                        i.external_attr or i.date_time != (1980, 1, 1, 0, 0, 0)):
                    raise ValueError("Not a GeoLab internal ZIP")
                names.add(i.filename.lower())
                path = dest.joinpath(*parts)
                path.parent.mkdir(parents=True, exist_ok=True)
                with path.open("xb") as out:
                    out.write(z.read(i))  # CRC checked independently by Python
            count = len(names)
    folder = dest / ROOT
    result = launcher(folder, "verify")
    assert str(count) + " tệp" in result
    assert (folder / "SBOM.cdx.json").read_bytes() == archive.with_suffix(".cdx.json").read_bytes()
    print("PASS ZIP SHA-256, Python CRC32, kit inventory and detached SBOM,", count, "files", flush=True)
    return folder


def launcher(folder, *args, status=0):
    result = run(["node", str(folder / "launcher.mjs"), *args], cwd=folder.parent,
                 timeout=12, capture_output=True, encoding="utf-8")
    assert result.returncode == status, result.stderr
    return result.stdout if not status else result.stderr


class Server:
    def __init__(self, folder, online=False):
        self.cmd = ["node", str(folder / "launcher.mjs"), "start"]
        if online:
            self.cmd += ["--renderer", "geogebra-test"]
        self.cwd = folder.parent

    def __enter__(self):
        self.proc = Popen(self.cmd, cwd=self.cwd, stdout=PIPE, stderr=STDOUT, encoding="utf-8")
        ready, lines = Event(), []

        def wait():
            for line in self.proc.stdout:
                lines.append(line)
                if EDITOR in line:
                    ready.set()
                    return
            ready.set()

        worker = Thread(target=wait, daemon=True)
        worker.start()
        if not ready.wait(timeout=12) or not any(EDITOR in s for s in lines) or self.proc.poll() is not None:
            self.__exit__()
            raise RuntimeError("Launcher did not start. Use free loopback ports 4173 and 4174. " + "".join(lines))
        return self

    def __exit__(self, *_):
        if self.proc.poll() is None:
            self.proc.terminate()
            self.proc.wait(timeout=8)
        self.proc.stdout.close()


class LoopbackOnly:
    def __init__(self, folder):
        self.folder = folder
        self.denied = []
        self.offline = []

    def intercept(self, route):
        url = route.request.url
        if url == LOADER:
            self.offline.append(url)
            route.abort("internetdisconnected")
            return
        if route.request.method == "GET" and url.startswith((EDITOR, FRAME)):
            path = urlsplit(url).path[1:]
            if url.startswith(EDITOR) and (path in {"popup.html", "geolab.css"} or path.startswith("geolab/")):
                root = self.folder / "extension"
                part = (root / path).resolve()
                if part.is_relative_to(root) and part.is_file():
                    types = {".mjs": "text/javascript", ".html": "text/html", ".css": "text/css",
                             ".json": "application/json", ".md": "text/plain"}
                    route.fulfill(path=part, content_type=types[part.suffix] + "; charset=utf-8")
                    return
            else:
                route.continue_()
                return
        self.denied.append(url)
        route.abort()


def locked(page):
    for name in ("review", "png", "ggb"):
        expect(page.locator("#" + name)).to_be_disabled()
    expect(page.locator("#review")).not_to_be_checked()


def long_file():
    names = ["P" + str(i).zfill(15) for i in range(100)]
    return {"version": 1, "objects": [
        {"id": key, "type": "point", "xy": [i + .123456789123, i % 3 + .123456789123],
         "hidden": i >= 4, "aux": i >= 4} for i, key in enumerate(names)
    ], "assertions": [
        {"type": "equal_angle", "args": [names[0], names[1], names[3]] * 2} for _ in range(100)
    ]}


def document_flow(page, root):
    source, status = page.locator("#source"), page.locator("#feedback")
    expect(page.locator("#kitMode")).to_contain_text("Nháp ngoại tuyến")
    expect(page.locator("#render")).to_be_enabled()
    assert page.locator("html").get_attribute("data-geolab-kit") == "test"
    for family in ("advanced", "graph", "space", "basic"):
        page.select_option("#family", family)
        expect(source).to_have_attribute("aria-invalid", "false")
        expect(page.locator("#draft")).to_be_visible()
        expect(page.locator("#render")).to_be_enabled()
        page.click("#showPrompt")
        expect(page.locator("#downloadPrompt")).to_be_enabled()
        assert len(page.locator("#promptText").input_value()) > 100
        page.click("#prompt .close")
    print("PASS local web editor, drafts and prompts for 4 families", flush=True)
    initial = source.input_value()
    page.locator("#fileInput").set_input_files({"name": "hỏng.json", "mimeType": "application/json", "buffer": b"{\xff}"})
    expect(status).to_contain_text("UTF-8")
    assert source.input_value() == initial
    locked(page)
    doc = long_file()
    original = json.dumps(doc, separators=(",", ":"))
    assert len(original) == 25038
    source.fill(original)
    expect(page.locator("#stats")).to_contain_text("100 điều kiện")
    with page.expect_download() as download:
        page.click("#saveJson")
    data = root.parent / "bài kiểm thử.json"
    download.value.save_as(data)
    assert data.stat().st_size <= 40000
    assert json.loads(data.read_bytes()) == doc
    source.fill('{"version":1,"version":1}')
    expect(source).to_have_attribute("aria-invalid", "true")
    expect(page.locator("#render")).to_be_disabled()
    page.locator("#fileInput").set_input_files(data)
    page.click('#replace button[value="replace"]')
    expect(page.locator("#exampleText")).to_contain_text(data.name)
    expect(page.locator("#stats")).to_contain_text("100 điều kiện")
    assert json.loads(source.input_value()) == doc
    summary = json.loads(launcher(root, "check", str(data)))
    assert summary["checks"] == 100
    backup, copy = root.parent / "sao lưu", root.parent / "mở lại.json"
    launcher(root, "backup", str(data), str(backup))
    launcher(root, "restore", str(backup), str(copy))
    assert data.read_bytes() == copy.read_bytes()
    print("PASS damaged UTF-8 keeps draft, duplicate JSON blocked, 100 checks → save, reopen, CLI backup and restore",
          flush=True)
    page.click("#render")
    expect(status).to_contain_text("nháp ngoại tuyến")
    locked(page)
    expect(source).to_be_editable()


def mirror(context):
    popup = context.new_page()
    popup.goto(EDITOR + "popup.html")
    with context.expect_page() as opened:
        popup.click("#manualGeometryDrawBtn")
    page = opened.value
    page.wait_for_load_state("load")
    expect(page).to_have_url(EDITOR + "geolab/index.html")
    expect(page.locator("#draft")).to_be_visible()
    assert page.evaluate("window.opener === null && location.protocol === 'http:'")
    failures = []
    page.on("requestfailed", lambda r: failures.append(r.failure) if r.url == FRAME + "applet.html" else None)
    page.click("#render")
    expect(page.locator("#feedback")).to_have_attribute("data-kind", "error", timeout=8500)
    if failures:
        # Chromium can restrict the address space of an intercepted HTTP document.
        # Do not grant permissions or claim a successful connection in that case.
        assert failures == ["net::ERR_BLOCKED_BY_LOCAL_NETWORK_ACCESS_CHECKS"], failures
        expect(page.locator("#feedback")).to_contain_text("giữ nguyên bảo vệ")
        expect(page.locator("#localRenderer a")).to_be_visible()
        expect(page.locator("#localRenderer a")).to_have_attribute("href", EDITOR)
        print("BLOCKED synthetic HTTP popup → local frame", failures[0], flush=True)
    else:
        expect(page.locator("#feedback")).to_contain_text("nháp ngoại tuyến")
        print("PASS HTTP popup → draft frame", flush=True)
    locked(page)
    popup.close()
    print("PASS exact packaged popup → packaged editor via HTTP mirror only, noopener, no export", flush=True)
    return page


def smoke(args, folder):
    with sync_playwright() as engine:
        browser = engine.chromium.launch(executable_path=str(args.browser.resolve()), headless=True,
                                         args=["--disable-background-networking"])
        context = browser.new_context(accept_downloads=True, service_workers="block",
                                      viewport={"width": 1440, "height": 960})
        context.set_default_timeout(10000)
        guard, errors = LoopbackOnly(folder), []
        context.route("**/*", guard.intercept)
        context.on("page", lambda page: page.on("pageerror", lambda err: errors.append(str(err))))
        try:
            with Server(folder):
                assert "đang bận" in launcher(folder, "start", status=1)
                print("PASS second start fails safely on busy ports", flush=True)
                page = context.new_page()
                response = page.goto(EDITOR)
                assert "frame-ancestors 'none'" in response.headers["content-security-policy"]
                assert response.headers["cache-control"] == "no-store"
                document_flow(page, folder)
                mirror(context).close()
                editor = page
                assert guard.offline == [] and guard.denied == []
            editor.click("#render")
            expect(editor.locator("#feedback")).to_contain_text("Start-GeoLab.cmd", timeout=8500)
            expect(editor.locator("#localRenderer a")).to_be_visible()
            locked(editor)
            editor.close()
            print("PASS missing helper gives the kit command and relocks exports. No CDN in draft", flush=True)
            with Server(folder, online=True):
                page = context.new_page()
                page.goto(EDITOR)
                expect(page.locator("#kitMode")).to_contain_text("Thử nghiệm có mạng")
                assert guard.offline == []
                for _ in range(2):
                    page.click("#render")
                    expect(page.locator("#feedback")).to_contain_text("Không tải được thư viện GeoGebra")
                    expect(page.locator("#source")).to_be_editable()
                    locked(page)
                assert guard.offline == [LOADER, LOADER] and not guard.denied
                assert not errors, errors
                print("PASS opt-in loader blocked twice locally, retry, source editable and exports disabled",
                      flush=True)
                page.close()
        finally:
            context.close()
            browser.close()


def main():
    cli = argparse.ArgumentParser(description=__doc__)
    cli.add_argument("--archive", required=True, type=Path)
    cli.add_argument("--sha256", required=True)
    cli.add_argument("--browser", required=True, type=Path)
    args = cli.parse_args()
    if not __debug__ or os.environ.get("NODE_ENV", "").strip().lower() == "production":
        raise RuntimeError("Use a non-production test environment with Python assertions enabled")
    with TemporaryDirectory(prefix="GeoLab bản thử ") as dest:
        folder = unpack(args.archive, args.sha256, Path(dest))
        smoke(args, folder)
        launcher(folder, "verify")
    print("PASS verified ZIP after test. No native MV3 installation and no remote applet success inferred.")


if __name__ == "__main__":
    main()
