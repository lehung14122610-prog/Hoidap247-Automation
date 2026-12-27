// Each problem and its answer are an editable training pair for the manual workflow.
export const examples = [
  {
    title: "Đường cao và trung tuyến",
    prompt: "Cho tam giác ABC. Dựng đường cao AH và trung tuyến AM. Đánh dấu góc vuông ở H và BM = MC.",
    spec: {
      version: 1, mode: "illustration", template: { kind: "triangle" },
      objects: [
        { id: "H", type: "foot", args: ["A", "edge_2"] },
        { id: "M", type: "midpoint", args: ["B", "C"] },
        { id: "AH", type: "segment", args: ["A", "H"], aux: true },
        { id: "AM", type: "segment", args: ["A", "M"] },
      ],
      assertions: [
        { type: "midpoint", args: ["M", "B", "C"] },
        { type: "perpendicular", args: ["AH", "edge_2"] },
      ],
      marks: [
        { type: "right_angle", args: ["A", "H", "B"] },
        { type: "equal_length", args: ["B", "M", "M", "C"] },
      ],
    },
  },
  {
    title: "Tam giác thường",
    prompt: "Vẽ một tam giác ABC bất kỳ.",
    spec: { version: 1, template: { kind: "triangle" } },
  },
  {
    title: "Tam giác vuông 3–4–5",
    prompt: "Vẽ tam giác ABC vuông tại A, AB = 4 và AC = 3. Kiểm tra BC = 5.",
    spec: {
      version: 1, mode: "measured", template: { kind: "right_triangle", base: 4, height: 3 },
      assertions: [
        { type: "right_angle", args: ["B", "A", "C"] },
        { type: "length", args: ["B", "C"], value: 5 },
      ],
    },
  },
  {
    title: "Tam giác cân",
    prompt: "Vẽ tam giác MNP cân tại M, kẻ MH vuông góc với NP.",
    spec: {
      version: 1, template: { kind: "isosceles_triangle", vertices: ["M", "N", "P"] },
      objects: [
        { id: "H", type: "foot", args: ["M", "edge_2"] },
        { id: "MH", type: "segment", args: ["M", "H"], aux: true },
      ],
      marks: [
        { type: "right_angle", args: ["M", "H", "P"] },
        { type: "equal_length", args: ["M", "N", "M", "P"] },
      ],
    },
  },
  {
    title: "Tam giác đều",
    prompt: "Vẽ tam giác đều ABC có cạnh bằng 5.",
    spec: {
      version: 1, mode: "measured", template: { kind: "equilateral_triangle", side: 5 },
      assertions: [{ type: "angle", args: ["A", "B", "C"], value: 60 }],
    },
  },
  {
    title: "Ba cạnh và đường tròn ngoại tiếp",
    prompt: "Cho AB = 5, BC = 7, CA = 6. Dựng tam giác ABC và đường tròn ngoại tiếp tâm O.",
    spec: {
      version: 1, mode: "measured", template: { kind: "triangle_sss", sides: [5, 7, 6] },
      objects: [
        { id: "O", type: "circumcenter", args: ["A", "B", "C"] },
        { id: "c", type: "circle", args: ["O", "A"] },
      ],
      assertions: [
        { type: "on_circle", args: ["B", "c"] },
        { type: "on_circle", args: ["C", "c"] },
      ],
    },
  },
  {
    title: "Hình chữ nhật",
    prompt: "Cho hình chữ nhật ABCD có AB = 7 và BC = 4. Hai đường chéo cắt nhau tại O.",
    spec: {
      version: 1, mode: "measured", template: { kind: "rectangle", base: 7, height: 4 },
      objects: [
        { id: "AC", type: "segment", args: ["A", "C"] },
        { id: "BD", type: "segment", args: ["B", "D"] },
        { id: "O", type: "intersection", args: ["AC", "BD"] },
      ],
      assertions: [{ type: "midpoint", args: ["O", "A", "C"] }],
    },
  },
  {
    title: "Hình vuông",
    prompt: "Vẽ hình vuông ABCD cạnh 4.",
    spec: { version: 1, mode: "measured", template: { kind: "square", side: 4 } },
  },
  {
    title: "Hình thang",
    prompt: "Vẽ hình thang ABCD có AB song song CD và đoạn nối trung điểm hai cạnh bên.",
    spec: {
      version: 1, template: { kind: "trapezoid" },
      objects: [
        { id: "M", type: "midpoint", args: ["A", "D"] },
        { id: "N", type: "midpoint", args: ["B", "C"] },
        { id: "MN", type: "segment", args: ["M", "N"], aux: true },
      ],
      assertions: [
        { type: "parallel", args: ["edge_1", "edge_3"] },
        { type: "parallel", args: ["MN", "edge_1"] },
      ],
    },
  },
  {
    title: "Hình bình hành",
    prompt: "Vẽ hình bình hành ABCD. Lấy M trên AB sao cho AM = AB/4, nối M với D.",
    spec: {
      version: 1, template: { kind: "parallelogram" },
      objects: [
        { id: "M", type: "point_on_segment", args: ["A", "B"], ratio: 0.25 },
        { id: "MD", type: "segment", args: ["M", "D"] },
      ],
      assertions: [{ type: "parallel", args: ["edge_2", "edge_4"] }],
    },
  },
  {
    title: "Đường tròn và đường kính",
    prompt: "Đường tròn tâm O bán kính OA = 3. Đường thẳng OA cắt đường tròn lần nữa tại B. Vẽ đường kính AB.",
    spec: {
      version: 1, mode: "measured", template: { kind: "circle", radius: 3 },
      objects: [
        { id: "d", type: "line", args: ["O", "A"], hidden: true },
        { id: "B", type: "intersection", args: ["circle_base", "d"], choice: "other", except: "A" },
        { id: "OB", type: "segment", args: ["O", "B"] },
      ],
      assertions: [{ type: "length", args: ["A", "B"], value: 6 }],
    },
  },
  {
    title: "Giao của hai đường tròn",
    prompt: "Cho O(0,0), I(4,0). Dựng hai đường tròn tâm O, I cùng bán kính 3 và nối giao điểm trên M với giao điểm dưới N.",
    spec: {
      version: 1, mode: "measured",
      objects: [
        { id: "O", type: "point", xy: [0, 0] },
        { id: "I", type: "point", xy: [4, 0] },
        { id: "c", type: "circle", args: ["O"], radius: 3 },
        { id: "k", type: "circle", args: ["I"], radius: 3 },
        { id: "M", type: "intersection", args: ["c", "k"], choice: "upper" },
        { id: "N", type: "intersection", args: ["c", "k"], choice: "lower" },
        { id: "MN", type: "segment", args: ["M", "N"] },
      ],
      assertions: [
        { type: "on_circle", args: ["M", "k"] },
        { type: "on_circle", args: ["N", "c"] },
      ],
    },
  },
  {
    title: "Song song và vuông góc",
    prompt: "Cho tam giác ABC. Qua A dựng d song song BC, dựng đường thẳng h qua A vuông góc BC. Gọi H là giao điểm của h và BC.",
    spec: {
      version: 1, template: { kind: "triangle" },
      objects: [
        { id: "d", type: "parallel", args: ["A", "edge_2"], aux: true },
        { id: "h", type: "perpendicular", args: ["A", "edge_2"], aux: true },
        { id: "H", type: "intersection", args: ["h", "edge_2"] },
      ],
      assertions: [{ type: "perpendicular", args: ["d", "h"] }],
      marks: [{ type: "right_angle", args: ["A", "H", "C"] }],
    },
  },
  {
    title: "Phân giác trong",
    prompt: "Dựng tia phân giác trong góc BAC của tam giác ABC. Tia đó cắt BC tại D.",
    spec: {
      version: 1, template: { kind: "triangle" },
      objects: [
        { id: "r", type: "angle_bisector", args: ["B", "A", "C"], aux: true },
        { id: "D", type: "intersection", args: ["r", "edge_2"] },
      ],
      assertions: [{ type: "on_segment", args: ["D", "edge_2"] }],
    },
  },
  {
    title: "Trọng tâm",
    prompt: "Cho tam giác ABC, hai trung tuyến AM và BN cắt nhau tại trọng tâm G.",
    spec: {
      version: 1, template: { kind: "triangle" },
      objects: [
        { id: "M", type: "midpoint", args: ["B", "C"] },
        { id: "N", type: "midpoint", args: ["A", "C"] },
        { id: "AM", type: "segment", args: ["A", "M"] },
        { id: "BN", type: "segment", args: ["B", "N"] },
        { id: "G", type: "centroid", args: ["A", "B", "C"] },
      ],
      assertions: [
        { type: "on_segment", args: ["G", "AM"] },
        { type: "on_segment", args: ["G", "BN"] },
      ],
    },
  },
];

export function formatSpec(spec) {
  const lines = Object.entries(spec).map(([name, value]) => {
    const key = "  " + JSON.stringify(name) + ": ";
    if (!Array.isArray(value) || value.length === 0) return key + JSON.stringify(value);
    return key + "[\n" + value.map(v => "    " + JSON.stringify(v)).join(",\n") + "\n  ]";
  });
  return "{\n" + lines.join(",\n") + "\n}";
}
