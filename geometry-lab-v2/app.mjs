import { forApplet } from "./geometry.mjs";
import { decodeDocument, prepareDocument, parseSpec } from "./document.mjs";
import { protocol, rendererOrigin } from "./origins.mjs";
import { prepareManual } from "./manual.mjs";
import { checkedFile, checkedPreviewProject } from "./export.mjs";
import { formatSpec } from "./examples.mjs";
import { catalog } from "./catalog.mjs";
import { sampleSchema } from "./prompt-schema.mjs";
import { draft, describeChecks } from "./draft.mjs";

const $ = id => document.getElementById(id);
const source = $("source"), example = $("example"), review = $("review"), family = $("family");
let fileRequest = 0;
let group = "basic", examples = catalog[group].samples;
let selection = 0, saved = "", plan = null, job = null, files = null, scheduled;
const frameOrigin = rendererOrigin(location);
const internalKit = document.documentElement.dataset.geolabKit === "test";
$("localRenderer").hidden = location.protocol !== "chrome-extension:";

function message(text, kind = "success") {
  $("feedback").textContent = text;
  $("feedback").dataset.kind = kind;
}
function warnings(entries) {
  const list = $("warnings");
  list.hidden = entries.length === 0;
  list.replaceChildren(...entries.map(entry => {
    const item = document.createElement("li");
    item.textContent = entry;
    return item;
  }));
}
function options() {
  const [width, height] = $("frameSize").value.split("x").map(Number);
  return { width, height, scale: Number($("scale").value) };
}
function updateSize() {
  const { width, height } = options();
  for (const choice of $("scale").options) {
    const k = Number(choice.value);
    choice.textContent = k + "× · " + width * k + " × " + height * k;
  }
}
function permissions() {
  review.disabled = !files;
  $("zoom").hidden = !files;
  $("png").disabled = !(review.checked && files?.png);
  $("ggb").disabled = !(review.checked && files?.ggb);
  $("render").disabled = !plan || Boolean(job);
  $("loading").hidden = !job;
}
function invalidate() {
  clearTimeout(scheduled);
  job?.abort();
  job = null;
  review.checked = false;
  $("result").hidden = true;
  $("result").removeAttribute("src");
  $("original").removeAttribute("src");
  $("inspector").close();
  if (files) URL.revokeObjectURL(files.url);
  files = null;
  $("checks").hidden = true;
  $("checkList").replaceChildren();
  $("engine").textContent = "Bản nháp";
  $("engine").classList.remove("real");
  permissions();
}
function refresh() {
  invalidate();
  $("counter").textContent = source.value.length.toLocaleString("vi-VN") + " ký tự";
  updateSize();
  try {
    plan = prepareManual(source.value, options());
    draft($("draft"), plan);
    $("draft").hidden = false;
    $("empty").hidden = true;
    source.setAttribute("aria-invalid", "false");
    $("mode").textContent = plan.mode === "measured" ? "Theo số đo đã nhập" : "Minh họa";
    $("stats").textContent = (plan.family === "space" ? "3D · " : "") + plan.points.length + " điểm · " + plan.verified +
      " điều kiện · " + plan.marks + " ký hiệu";
    const dimension = { base: "đáy", height: "chiều cao", side: "cạnh", top: "đáy trên",
      offset: "độ lệch ngang", radius: "bán kính", degrees: "góc tại A", ab: "AB", ac: "AC",
      angleB: "góc tại B", angleC: "góc tại C", width: "đường chéo ngang", above: "chiều cao trên",
      below: "chiều cao dưới", length: "chiều dài" };
    if (plan.family === "space") {
      dimension.width = "chiều rộng";
      $("engine").textContent = "Nháp 3D · nét khuất khi xuất";
    }
    message(plan.assumed.length
      ? "Kích thước minh họa gồm " + plan.assumed.map(k => dimension[k]).join(", ") + "."
      : "Dữ liệu hợp lệ. Hãy đối chiếu bản nháp với đề bài.");
    const entries = describeChecks(plan);
    $("checks").hidden = !entries.length;
    $("checkList").replaceChildren(...entries.map(text => {
      const li = document.createElement("li");
      li.textContent = text;
      return li;
    }));
    warnings(plan.warnings);
  } catch (error) {
    plan = null;
    const unsupported = error.code === "UNSUPPORTED";
    const ask = error.code === "CLARIFY" || unsupported;
    source.setAttribute("aria-invalid", String(!ask));
    $("draft").hidden = true;
    $("empty").hidden = false;
    $("empty").textContent = unsupported ? "Chưa hỗ trợ phép dựng này" : ask ? "Cần bổ sung dữ kiện" : "Chưa thể dựng hình";
    $("mode").textContent = "";
    $("stats").textContent = "";
    warnings([]);
    message(error.message, ask ? "info" : "error");
  }
  permissions();
}
function scheduleDraft() {
  plan = null;
  invalidate();
  $("draft").hidden = true;
  $("empty").hidden = true;
  $("mode").textContent = $("stats").textContent = "";
  warnings([]);
  message("Đang kiểm tra…");
  scheduled = setTimeout(refresh, 140);
}

// One origin-isolated applet per request. Close its channel and discard any late reply
// if the editor changes, the user cancels or loading times out.
function requestImage(current, scale, signal) {
  return new Promise((resolve, reject) => {
    const frame = document.createElement("iframe");
    const { port1, port2 } = new MessageChannel();
    frame.src = frameOrigin + "/applet.html";
    if (current.family === "space") frame.className = "spaceFrame";
    const factor = current.family === "space" ? scale : 1;
    frame.width = current.view.w * factor + 24;
    frame.height = current.view.h * factor + 24;
    frame.title = "GeoGebra Classic";
    frame.tabIndex = -1;
    frame.setAttribute("aria-hidden", "true");
    frame.setAttribute("sandbox", "allow-scripts allow-same-origin");
    frame.referrerPolicy = "no-referrer";
    let connected = false;
    const handshake = setTimeout(() => {
      if (internalKit) $("localRenderer").hidden = false;
      finish(new Error(internalKit
        ? "Không kết nối được với khung cục bộ. Kiểm tra Start-GeoLab.cmd. Nếu Chrome chặn khung, giữ nguyên bảo vệ, lưu JSON và mở bản web cục bộ."
        : "Không thấy bộ kết xuất cục bộ. Chạy node geometry-lab-v2/serve.mjs rồi thử lại."));
    }, 5000);
    const timer = setTimeout(() => finish(new Error(
      "GeoGebra chưa phản hồi. Kiểm tra kết nối rồi thử lại. Bản nháp vẫn có thể chỉnh sửa.")), 120000);
    const cancel = () => finish(new Error("Đã hủy dựng hình."));
    function finish(error, payload) {
      clearTimeout(handshake);
      clearTimeout(timer);
      signal.removeEventListener("abort", cancel);
      port1.close();
      frame.remove();
      if (error) reject(error);
      else resolve(payload);
    }
    signal.addEventListener("abort", cancel, { once: true });
    port1.onmessage = event => {
      if (!connected) {
        if (event.data?.ready !== protocol) return finish(new Error("Bộ kết xuất không tương thích."));
        if (event.data.mode === "draft") {
          return finish(new Error("Đang ở chế độ nháp ngoại tuyến. Hãy lưu JSON. Chỉ bật GeoGebra thử nghiệm theo hướng dẫn khi có quyền sử dụng."));
        }
        clearTimeout(handshake);
        connected = true;
        port1.postMessage({ plan: forApplet(current), scale });
        return;
      }
      if (event.data?.error) finish(new Error(event.data.error));
      else finish(null, event.data);
    };
    frame.addEventListener("load", () => {
      frame.contentWindow.postMessage({ hello: protocol }, frameOrigin, [port2]);
    }, { once: true });
    document.body.append(frame);
  });
}

// Dimension and checksum checks cannot detect an empty canvas. Composite
// against the white preview so transparent or nearly invisible pixels do
// not count. A single visible point is sufficient for a minimal diagram.
function requireInk(image, family) {
  const buffer = document.createElement("canvas");
  buffer.width = image.naturalWidth;
  buffer.height = image.naturalHeight;
  const ctx = buffer.getContext("2d", { alpha: false });
  if (!ctx) throw new Error("Không thể kiểm tra ảnh PNG.");
  ctx.fillStyle = "#fff";
  ctx.fillRect(0, 0, buffer.width, buffer.height);
  ctx.drawImage(image, 0, 0);
  const data = ctx.getImageData(0, 0, buffer.width, buffer.height).data;
  let ink = 0;
  for (let i = 0; i < data.length; i += 4) {
    if (Math.min(data[i], data[i + 1], data[i + 2]) < 235 && ++ink >= 12) return;
  }
  throw new Error(family === "space"
    ? "GeoGebra 3D trả ảnh trống. Kiểm tra WebGL và thử lại."
    : "GeoGebra trả ảnh trống. Kiểm tra khung nhìn và thử lại.");
}

async function render() {
  refresh();
  if (!plan) return;
  const current = plan, { width, height, scale } = options();
  const control = new AbortController();
  job = control;
  permissions();
  message("Đang kiểm tra các đối tượng và tỉ lệ trong GeoGebra…");
  let url;
  try {
    const result = await requestImage(current, scale, control.signal);
    if (control.signal.aborted) return;
    const size = [width * scale, height * scale];
    const png = new Blob([await checkedFile(result.png, "png", size)], { type: "image/png" });
    if (control.signal.aborted) return;
    url = URL.createObjectURL(png);
    const image = $("result");
    image.src = url;
    await image.decode();
    if (control.signal.aborted) return;
    requireInk(image, current.family);
    let ggb;
    try {
      const project = await checkedPreviewProject(result.ggb, current.items, result.stamp);
      ggb = new Blob([project], { type: "application/vnd.geogebra.file" });
    } catch {
      if (control.signal.aborted) return;
      warnings([...current.warnings, "Không xác minh được tệp .ggb. Bạn vẫn có thể duyệt và tải PNG."]);
    }
    if (control.signal.aborted) return;
    files = { png, ggb, url };
    url = null;
    image.hidden = false;
    $("draft").hidden = true;
    $("engine").textContent = "GeoGebra " + result.version;
    $("engine").classList.add("real");
    message("PNG " + size.join(" × ") + " px. Kiểm tra hình rồi đánh dấu duyệt để tải.");
  } catch (error) {
    if (!control.signal.aborted) message(error.message, "error");
  } finally {
    if (url) URL.revokeObjectURL(url);
    if (control === job) {
      job = null;
      permissions();
    }
  }
}

function download(blob, name) {
  const link = document.createElement("a");
  link.href = URL.createObjectURL(blob);
  link.download = name;
  document.body.append(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(link.href), 60000);
}

function confirmReplace() {
  if (source.value === saved) return Promise.resolve(true);
  const dialog = $("replace");
  dialog.returnValue = "cancel";
  dialog.showModal();
  return new Promise(resolve => dialog.addEventListener("close",
    () => resolve(dialog.returnValue === "replace"), { once: true }));
}

function loadSample(index) {
  const item = examples[index];
  selection = example.selectedIndex = index;
  $("exampleText").textContent = item.prompt;
  saved = source.value = formatSpec(item.spec);
  source.scrollTop = 0;
  refresh();
}

for (const [key, entry] of Object.entries(catalog)) family.add(new Option(entry.title, key));
function loadGroup(key) {
  group = family.value = key;
  examples = catalog[key].samples;
  example.replaceChildren(...examples.map(({ title }, i) => new Option(title, i)));
  loadSample(0);
}
family.onchange = async () => {
  const next = family.value;
  family.value = group;
  if (await confirmReplace()) loadGroup(next);
};
example.addEventListener("change", async () => {
  const next = example.selectedIndex;
  example.selectedIndex = selection;
  if (await confirmReplace()) loadSample(next);
});
$("reset").onclick = async () => { if (await confirmReplace()) loadSample(selection); };
$("openFile").onclick = () => $("fileInput").click();
$("fileInput").onchange = async event => {
  const request = ++fileRequest;
  const file = event.target.files[0];
  event.target.value = "";
  if (!file || !(await confirmReplace())) return;
  const original = source.value;
  const stale = () => request !== fileRequest || source.value !== original;
  try {
    if (file.size > 160000) throw new Error("Tệp quá lớn. Chỉ nhận tối đa 40.000 ký tự.");
    const bytes = new Uint8Array(await file.arrayBuffer());
    if (stale()) return;
    saved = source.value = decodeDocument(bytes);
    $("exampleText").textContent = "Đã mở tệp " + file.name + ". Nạp lại mẫu để trở về ví dụ đang chọn.";
    refresh();
  } catch (error) {
    if (stale()) return;
    review.checked = false;
    permissions();
    message("Đã giữ bản nháp cũ. " + (error instanceof Error ? error.message : "Không đọc được tệp JSON."), "error");
  }
};
source.addEventListener("input", scheduleDraft);
$("format").onclick = () => {
  try {
    const pristine = source.value === saved;
    source.value = prepareDocument(source.value, formatSpec);
    if (pristine) saved = source.value;
    refresh();
  } catch (error) { message(error.message, "error"); }
};
$("saveJson").onclick = () => {
  try {
    const json = prepareDocument(source.value);
    download(new Blob([json], { type: "application/json" }), "hinh-hoc.json");
  } catch (error) { message(error.message, "error"); }
};
$("frameSize").onchange = $("scale").onchange = refresh;
$("render").onclick = render;
$("cancel").onclick = () => { refresh(); message("Đã hủy. Bạn có thể sửa bản nháp.", "info"); };
review.onchange = permissions;
for (const kind of ["ggb", "png"]) {
  $(kind).onclick = () => {
    if (review.checked && files?.[kind]) download(files[kind], "hinh-hoc." + kind);
  };
}
$("showGuide").onclick = () => $("guide").showModal();
document.querySelectorAll(".close").forEach(button => {
  button.onclick = () => button.closest("dialog").close();
});
$("zoom").onclick = () => {
  if (!files) return;
  $("original").src = files.url;
  $("inspector").showModal();
  document.querySelector(".original").scrollTo(0, 0);
};

let promptRequest = 0;
async function loadPrompt() {
  const token = ++promptRequest;
  const mini = $("promptType").value === "mini";
  const name = $("promptType").value === "system" ? "SYSTEM_PROMPT.md" :
    $("promptType").value === "route" ? "ROUTER.md" :
    (mini ? catalog[group].mini : catalog[group].full);
  $("promptText").value = "";
  $("downloadPrompt").disabled = true;
  $("copyStatus").textContent = "";
  $("copyPrompt").disabled = true;
  try {
    const response = await fetch("./" + name);
    if (!response.ok) throw Error();
    let text = await response.text();
    if (token !== promptRequest) return;
    if (mini) {
      // Only the bundled example is included, never the contents of the editor.
      const sample = examples[selection];
      text += "\nĐề mẫu — " + sample.prompt + "\n" + JSON.stringify(sample.spec) + "\n";
    }
    $("promptText").value = text;
    $("copyPrompt").disabled = $("downloadPrompt").disabled = false;
  } catch {
    if (token === promptRequest) $("copyStatus").textContent = "Không đọc được tệp " + name + ".";
  }
}
$("showPrompt").onclick = () => { $("prompt").showModal(); loadPrompt(); };
$("promptType").onchange = loadPrompt;
$("downloadSubset").onclick = () => {
  const rule = sampleSchema(examples[selection].spec);
  download(new Blob([JSON.stringify(rule) + "\n"], { type: "application/schema+json" }),
    "geolab-" + group + "-" + (selection + 1) + ".schema.json");
};
$("downloadPrompt").onclick = () => {
  download(new Blob([$("promptText").value], { type: "text/plain;charset=utf-8" }), "geometry-prompt.md");
};
$("copyPrompt").onclick = async () => {
  try {
    await navigator.clipboard.writeText($("promptText").value);
    $("copyStatus").textContent = "Đã sao chép hướng dẫn.";
  } catch {
    $("promptText").select();
    $("copyStatus").textContent = "Đã chọn nội dung. Nhấn Ctrl+C hoặc ⌘C để sao chép.";
  }
};
loadGroup("basic");
