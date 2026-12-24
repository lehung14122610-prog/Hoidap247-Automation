import { examples } from "./examples.mjs";
import { advanced } from "./plane-examples.mjs";
import { graphs } from "./graph-examples.mjs";
import { spaceExamples } from "./space-examples.mjs";

// Only the human selects a group. The compiler uses the family declared in the JSON.
export const catalog = {
  basic: { title: "Hình phẳng · cơ bản", samples: examples, full: "BASIC_PROMPT.md", mini: "MINI_PROMPT.md" },
  advanced: { title: "Hình phẳng · nâng cao", samples: advanced, full: "PLANE_PROMPT.md", mini: "PLANE_MINI.md" },
  graph: { title: "Đồ thị và conic", samples: graphs, full: "GRAPH_PROMPT.md", mini: "GRAPH_MINI.md" },
  space: { title: "Hình không gian · 3D", samples: spaceExamples, full: "SPACE_PROMPT.md", mini: "SPACE_MINI.md" },
};
