"""Offline, fixture-only integration run. No CDN downloads, profiles or real services."""
import argparse
from contextlib import contextmanager
import base64
import hashlib
import importlib.util
import json
from pathlib import Path
import subprocess
from tempfile import TemporaryDirectory
from urllib.parse import urlsplit

from playwright.sync_api import expect, sync_playwright

ROOT = Path(__file__).resolve().parents[2]
spec = importlib.util.spec_from_file_location("geolab_suite", ROOT / "geometry-lab-v2/tests/browser.py")
suite = importlib.util.module_from_spec(spec)
spec.loader.exec_module(suite)
EDITOR = "http://127.0.0.1:4173/"
FRAME = "http://127.0.0.1:4174/"
GROUPS = {"basic": 15, "advanced": 18, "graph": 24, "space": 25}


def package_url(directory):
    manifest = json.loads((directory / "manifest.json").read_text())
    assert sorted(manifest) == ["action", "key", "manifest_version", "name", "version"]
    digest = hashlib.sha256(base64.b64decode(manifest["key"])).hexdigest()[:32]
    package_id = "".join(chr(97 + int(digit, 16)) for digit in digest)
    return "chrome-extension://" + package_id + "/"


class OfflineRoutes:
    def __init__(self, package, cache):
        self.url = package_url(package)
        self.cache = cache
        self.denied, self.assets = [], []

    def handle(self, route):
        req = route.request
        if req.method == "GET":
            if req.url.startswith((EDITOR, FRAME, self.url)):
                return route.continue_()
            if self.cache and req.url.startswith("https://www.geogebra.org/apps/"):
                key = hashlib.sha256(req.url.encode()).hexdigest()
                content, meta = self.cache / key, self.cache / (key + ".json")
                if content.is_file() and meta.is_file():
                    url, headers = json.loads(meta.read_text())
                    if url == req.url:
                        allowed = {"content-type", "access-control-allow-origin", "cross-origin-resource-policy"}
                        safe = {k: v for k, v in headers.items() if k.lower() in allowed}
                        self.assets.append(url)
                        return route.fulfill(body=content.read_bytes(), headers=safe)
        self.denied.append((req.method, urlsplit(req.url).hostname))
        return route.abort()


def open_editor(context, base):
    popup = context.new_page()
    popup.goto(base + "popup.html", timeout=15000)
    if base.startswith("chrome-extension://"):
        identity = popup.evaluate("""async () => ({
            id: chrome.runtime.id, installed: chrome.runtime.getManifest().manifest_version,
            popup: await chrome.action.getPopup({})
        })""")
        assert identity == {"id": urlsplit(base).hostname, "installed": 3, "popup": base + "popup.html"}
    link = popup.locator("#manualGeometryDrawBtn")
    expect(link).to_have_attribute("href", "geolab/index.html")
    with context.expect_page(timeout=10000) as opened:
        link.click()
    page = opened.value
    page.set_default_timeout(10000)
    expect(page).to_have_url(base + "geolab/index.html")
    page.wait_for_load_state("load")
    expect(page.locator("#example option")).to_have_count(GROUPS["basic"])
    expect(page.locator("#draft")).to_be_visible()
    assert page.evaluate("window.opener === null")
    if base == EDITOR:
        expect(page.locator("#localRenderer")).to_be_hidden()
    else:
        expect(page.locator("#localRenderer")).to_be_visible()
    popup.close()
    return page


def missing_frame(page):
    # An empty local frame must not receive a plan, enable export or consume a
    # request to load GeoGebra. A retry must work after the renderer returns.
    url = FRAME + "applet.html"
    page.route(url, lambda route: route.fulfill(content_type="text/html", body="<!doctype html><title>empty</title>"))
    page.locator("#render").click()
    expect(page.locator("#feedback")).to_contain_text("node geometry-lab-v2/serve.mjs", timeout=9000)
    for action in ("review", "png", "ggb"):
        expect(page.locator("#" + action)).to_be_disabled()
    expect(page.locator("#render")).to_be_enabled()
    page.unroute(url)
    print("PASS missing renderer fails closed, editing and retry remain available", flush=True)


@contextmanager
def staging(package):
    # Serve actual HTTP responses on loopback. Synthesised top-level responses
    # have no local peer address for Chromium's local network access checks.
    process = subprocess.Popen(["node", "integration/geolab/mirror.mjs", str(package)],
                               cwd=ROOT, stdout=subprocess.PIPE, text=True)
    try:
        assert EDITOR in process.stdout.readline()
        yield EDITOR
    finally:
        process.terminate()
        process.wait(timeout=10)


def phases(options):
    # Playwright's simulated clock affects the whole browser context, including
    # future pages and the applet's WebGL animation timers. Keep it out of all
    # real render runs. A fresh profile also releases each group's GPU contexts.
    groups = list(GROUPS) if options.group == "all" else (
        [] if options.group == "draft" else [options.group])
    jobs = [(group, False) for group in groups]
    if options.extra:
        jobs.append(("draft", True))
    if not jobs and not options.faults:
        jobs.append(("draft", False))

    def phase(group, extra, site, faults):
        return argparse.Namespace(**{**vars(options), "group": group, "extra": extra,
                                     "site": site, "faults": faults,
                                     "evidence": options.evidence if extra else None})

    for i, (group, extra) in enumerate(jobs):
        yield phase(group, extra, options.site and i == len(jobs) - 1, False)
    if options.faults:
        yield phase("draft", False, options.site, True)


def run(args, work):
    package = work / "extension"
    subprocess.run(["node", "extension/build.js", "--geolab-only", str(package)], cwd=ROOT, check=True)
    routes = OfflineRoutes(package, args.cache)
    base = EDITOR if args.mirror else routes.url
    switches = ["--disable-background-networking"]
    if not args.mirror:
        switches += ["--disable-extensions-except=" + str(package), "--load-extension=" + str(package)]
    with staging(package) as origin, sync_playwright() as pw:
        context = pw.chromium.launch_persistent_context(
            str(work / "isolated"), headless=True, executable_path=str(args.browser.resolve()),
            args=switches, accept_downloads=True, service_workers="block",
            channel=None if args.mirror else "chromium",
            # Native unpacked verification must keep Chromium's sandbox on.
            # Leave the HTTP-only headless-shell runner's launch settings unchanged.
            chromium_sandbox=None if args.mirror else True,
            viewport={"width": 1440, "height": 960},
        )
        errors = []
        context.on("page", lambda page: page.on("pageerror", lambda error: errors.append(str(error))))
        context.route("**/*", routes.handle)
        try:
            page = open_editor(context, base)
            print("PASS popup → editor", "HTTP fixture" if args.mirror else "MV3 unpacked", flush=True)
            suite.test_editor(page, work, routes.assets)
            missing_frame(page)
            assert not routes.assets and not routes.denied
            page.close()
            if args.faults:
                from fault_test import verify_faults
                verify_faults(lambda: open_editor(context, base), routes, FRAME)
            groups = [] if args.group == "draft" else [args.group]
            for group in groups:
                page = open_editor(context, base)
                path = work / group
                path.mkdir()
                page.locator("#family").select_option(group)
                count = suite.test_exports(page, path)
                assert count == GROUPS[group]
                suite.test_reopen(page, origin, path, count, group)
                page.close()
                assert routes.assets and not routes.denied, routes.denied
            if args.extra:
                from extra_test import verify_extra
                folder = args.evidence.resolve() if args.evidence else work / "extra"
                if folder.is_relative_to(ROOT) or folder.exists():
                    raise ValueError("Choose a fresh evidence directory outside the checkout")
                verify_extra(context, open_editor(context, base), suite, ROOT, FRAME, folder, args.precision)
            if args.site:
                from site_test import verify_site
                verify_site(context, work, ROOT, suite, origin, args.group != "draft" or args.extra, args.faults, args.esbuild)
            assert not routes.denied, routes.denied
            assert not errors, errors
            print("PASS no external access, cache hits", len(routes.assets), flush=True)
        finally:
            context.close()


if __name__ == "__main__":
    cli = argparse.ArgumentParser(description=__doc__)
    cli.add_argument("--browser", required=True, type=Path, help="Path to a local Chromium binary")
    cli.add_argument("--mirror", action="store_true", help="HTTP fixture for headless-shell, not an MV3 test")
    cli.add_argument("--faults", action="store_true", help="Simulate offline CDN, deadlines and invalid renderer replies")
    extras = cli.add_mutually_exclusive_group()
    extras.add_argument("--precision", action="store_true", help="Round-trip the eight numeric boundary fixtures")
    extras.add_argument("--extra", action="store_true", help="Render 12 drawings outside the catalog")
    cli.add_argument("--evidence", type=Path, help="New external directory for --extra or --precision fixture PNG and GGB files only")
    cli.add_argument("--esbuild", type=Path, help="Optional local esbuild binary to bundle both site and Worker fixtures")
    cli.add_argument("--site", action="store_true", help="Also exercise the synthetic staff panel and Worker")
    cli.add_argument("--cache", type=Path, help="Offline URL-hash cache of licensed GeoGebra app assets")
    cli.add_argument("--group", choices=["draft", "all", *GROUPS], default="draft")
    args = cli.parse_args()
    args.extra = args.extra or args.precision
    if args.esbuild and not args.site:
        cli.error("--esbuild requires --site")
    if args.evidence and not args.extra:
        cli.error("--evidence requires --extra or --precision")
    if (args.group != "draft" or args.extra) and not args.cache:
        cli.error("Export tests require an existing --cache. No network fallback.")
    for job in phases(args):
        name = "faults" if job.faults else "extra" if job.extra else job.group
        if job.extra and job.precision:
            name = "precision"
        print("PROFILE", name, "site" if job.site else "editor", flush=True)
        with TemporaryDirectory(prefix="geolab-run-") as temp:
            run(job, Path(temp))
