"""Independent structural checks. A schema pass does not prove mathematical validity."""
import json
from pathlib import Path
import subprocess

from jsonschema import Draft202012Validator as Validator

HERE = Path(__file__).resolve().parent
ROOT = HERE.parents[1]
full = json.loads((ROOT / "geometry-lab-v2/schema.json").read_text(encoding="utf-8"))
Validator.check_schema(full)
validator = Validator(full)
source = """
import {extraCases} from './integration/geolab/cases.mjs';
import {precisionCases} from './integration/geolab/precision-cases.mjs';
import {sampleSchema} from './geometry-lab-v2/prompt-schema.mjs';
for (const {name, spec} of [...extraCases, ...precisionCases])
    console.log(JSON.stringify({name, spec, compact: sampleSchema(spec)}));
"""
lines = subprocess.check_output(["node", "--input-type=module", "-e", source], cwd=ROOT, text=True).splitlines()
assert len(lines) == 20
for line in lines:
    item = json.loads(line)
    spec, rule = item["spec"], item["compact"]
    Validator.check_schema(rule)
    for check in [validator, Validator(rule)]:
        check.validate(spec)
        check.validate({"version": 1, "question": "Cần chọn giao điểm nào?"})
        for illegal in [{**spec, "url": "https://invalid.example/"},
                        {**spec, "commands": []}, {**spec, "family": "unknown"},
                        {**spec, "version": True}, {**spec, "unsupported": "?"}]:
            assert not check.is_valid(illegal), item["name"]
print(f"PASS {len(lines)} extra constructions under full and compact schemas")


def unique(pairs):
    obj = {}
    for key, value in pairs:
        if key in obj:
            raise ValueError("duplicate")
        obj[key] = value
    return obj


cases = json.loads((HERE / "weak-inputs.json").read_text(encoding="utf-8"))
assert len(cases) == len({case["name"] for case in cases}) == 32
counts = {None: 0, True: 0, False: 0}
for case in cases:
    try:
        obj = json.loads(case["raw"], object_pairs_hook=unique)
    except ValueError:
        valid = None
    else:
        valid = validator.is_valid(obj)
    assert valid is case["schema"], (case["name"], valid, case["schema"])
    counts[valid] += 1
print(f"PASS {len(cases)} synthetic inputs: {counts[None]} parse rejections, {counts[False]} schema rejections, "
      f"{counts[True]} require semantic checks")
