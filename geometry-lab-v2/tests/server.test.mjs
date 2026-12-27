import test from "node:test";
import assert from "node:assert/strict";
import http from "node:http";
import { start } from "../serve.mjs";

// Do not reuse pooled keep-alive sockets from a server closed by an earlier test.
let nextPort = 46173;
async function withServer(t) {
  while (nextPort < 46203) {
    const port = nextPort;
    nextPort += 2;
    try {
      const server = await start(port);
      t.after(server.close);
      return server;
    } catch (error) {
      if (error.code !== "EADDRINUSE") throw error;
    }
  }
  throw Error("Không có cặp cổng rảnh để thử máy chủ.");
}

test("Máy chủ chỉ dùng cổng hợp lệ", async () => {
  for (const port of [0, 443, 1.2, 65535, NaN, "4173"]) await assert.rejects(start(port));
});
test("Giao diện và applet dùng hai origin riêng, không phục vụ chéo tài liệu riêng", async t => {
  const { editorOrigin, frameOrigin } = await withServer(t);
  assert.notEqual(editorOrigin, frameOrigin);
  const editor = await fetch(editorOrigin);
  assert.equal(editor.status, 200);
  assert.match(await editor.text(), /Dựng hình với GeoGebra/);
  const policy = editor.headers.get("content-security-policy");
  assert.ok(policy.includes("frame-src " + frameOrigin));
  assert.ok(!policy.includes("unsafe-") && !policy.includes("geogebra.org"));
  const frame = await fetch(frameOrigin + "/applet.html");
  const framePolicy = frame.headers.get("content-security-policy");
  assert.ok(framePolicy.includes("frame-ancestors " + editorOrigin));
  assert.ok(!framePolicy.includes("unsafe-eval"));
  assert.match(await frame.text(), /applet\.mjs/);
  for (const name of ["index.html", "app.mjs", "SYSTEM_PROMPT.md", "MINI_PROMPT.md", "examples.mjs"]) {
    assert.equal((await fetch(frameOrigin + "/" + name)).status, 404);
    assert.equal((await fetch(editorOrigin + "/" + name)).status, 200);
  }
  assert.equal((await fetch(editorOrigin + "/applet.html")).status, 404);
  const schema = await fetch(editorOrigin + "/schema.json");
  assert.match(schema.headers.get("content-type"), /application\/json/);
  assert.ok((await schema.json()).$defs.operation);
});
test("Từ chối đường dẫn ngoài danh sách, truy vấn, ghi và Host lạ", async t => {
  const { editorOrigin, frameOrigin } = await withServer(t);
  for (const origin of [editorOrigin, frameOrigin]) {
    for (const path of ["serve.mjs", "tests/browser.py", "not-found", "contract.mjs?q=1", "..%2Fsecret"]) {
      assert.equal((await fetch(origin + "/" + path)).status, 404);
    }
    assert.equal((await fetch(origin, { method: "POST", body: "{}" })).status, 404);
    assert.equal((await fetch(origin, { method: "HEAD" })).status, 200);
    const status = await new Promise((resolve, reject) => {
      http.get(origin, { headers: { Host: "example.invalid" } }, res => {
        res.resume();
        resolve(res.statusCode);
      }).on("error", reject);
    });
    assert.equal(status, 404);
  }
});

test("Tất cả module import tĩnh của trình biên tập và applet tải được đúng origin", async t => {
  const {editorOrigin,frameOrigin}=await withServer(t);
  async function modules(entry){
    const seen=new Set();
    async function walk(url){
      if(seen.has(url))return;seen.add(url);
      const response=await fetch(url);
      assert.equal(response.status,200,url);
      assert.match(response.headers.get("content-type"),/text\/javascript/);
      const text=await response.text();
      for(const [,specifier] of text.matchAll(/(?:from|import)\s*["'](\.\/[^"']+\.mjs)["']/g))
        await walk(new URL(specifier,url).href);
    }
    await walk(entry);
    return seen;
  }
  const editor=await modules(editorOrigin+"/app.mjs"),frame=await modules(frameOrigin+"/applet.mjs");
  assert.ok(editor.size>15 && frame.size>=5);
  assert.ok(![...frame].some(url=>/graph\.mjs|construction\.mjs|examples\.mjs/.test(url)));
});
