"""Cross-check the downloadable schemas with an independent draft-2020-12 validator."""
import json
from pathlib import Path
import subprocess
from jsonschema import Draft202012Validator as Validator

ROOT = Path(__file__).resolve().parents[1]
source = """
import {catalog} from './catalog.mjs';
import {sampleSchema} from './prompt-schema.mjs';
for (const [group, {samples}] of Object.entries(catalog)) {
  for (const {spec, title} of samples) console.log(JSON.stringify({group, title, spec, rule:sampleSchema(spec)}));
}
"""
lines = subprocess.check_output(["node", "--input-type=module", "-e", source], cwd=ROOT, text=True).splitlines()
full = json.loads((ROOT / "schema.json").read_text())
Validator.check_schema(full)
universal = Validator(full)
lengths = []
for line in lines:
    data = json.loads(line)
    spec, rule = data["spec"], data["rule"]
    Validator.check_schema(rule)
    reduced = Validator(rule)
    for validator in [universal, reduced]:
        validator.validate(spec)
        validator.validate({"version": 1, "question": "Cần thêm dữ kiện nào?"})
        validator.validate({"version": 1, "unsupported": "Ngoài phạm vi."})
        for bad in [
            {**spec, "unknown": True}, {**spec, "version": 0}, {**spec, "question": "?"}, {**spec, "unsupported": "?"},
            {"version": 1, "unsupported": " "}, {"version": 1, "objects": [{"type": "run", "id": "x"}]},
        ]:
            assert not validator.is_valid(bad), (data["title"], bad)
    if "template" in spec:
        other = {**spec, "template": {"kind": "circle" if spec["template"]["kind"] != "circle" else "square"}}
        assert not reduced.is_valid(other)
    lengths.append(len(json.dumps(rule, ensure_ascii=False, separators=(",", ":")).encode("utf-8")))
print(f"PASS {len(lines)} examples in both full and compact schemas ({min(lengths)}–{max(lengths)} bytes)")
