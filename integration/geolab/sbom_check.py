"""Validate the kit's detached SBOM against pinned public CycloneDX schemas offline.

Supply schema/{bom-1.5,spdx,jsf-0.82}.schema.json from CycloneDX/specification
commit 52dc6af1178c975df9b4e880ed34fee682daa7de, not an unversioned network URL.
This checker is a test tool, never shipped in the manual ZIP.
"""
import argparse
from hashlib import sha256
import json
from pathlib import Path
from zipfile import ZipFile

from jsonschema import Draft7Validator
from referencing import Registry, Resource

SCHEMAS = {
    "bom-1.5.schema.json": "d2fd5b1582bfe5a5f43f807ae1050a06fd8f0b4e126a870f8ca7cc0a2795af53",
    "jsf-0.82.schema.json": "1772621c81d94ec2ae38fd39ee2dff6ca17b3c0fe2bbd8b9a0ce734429489c85",
    "spdx.schema.json": "c749a3e14f65eacf4398cc92d0e505cfe050898ef4f2bfc48090c34c2a4395c2",
}


def require(ok, reason):
    if not ok:
        raise ValueError(reason)


def validator(directory):
    resources = []
    for name, fingerprint in SCHEMAS.items():
        doc = json.loads((directory / name).read_bytes())
        canonical = json.dumps(doc, ensure_ascii=False, sort_keys=True, separators=(",", ":")).encode()
        require(sha256(canonical).hexdigest() == fingerprint, "Unexpected schema content for " + name)
        resources.append((doc["$id"], Resource.from_contents(doc)))
    registry = Registry().with_resources(resources)
    root = resources[0][1].contents
    Draft7Validator.check_schema(root)
    return Draft7Validator(root, registry=registry, format_checker=Draft7Validator.FORMAT_CHECKER)


def check(archive, expected, directory):
    require(archive.is_file() and archive.stat().st_size <= 12 * 1024**2, "Unexpected size")
    detached = archive.with_suffix(".cdx.json")
    require(detached.stat().st_size <= 2 * 1024**2, "Unexpected SBOM size")
    data = detached.read_bytes()
    with archive.open("rb") as stream:
        require(sha256(stream.read()).hexdigest() == expected.lower(), "Unexpected archive digest")
        with ZipFile(stream) as bundle:
            members = bundle.infolist()
            require(0 < len(members) <= 192 and sum(i.file_size for i in members) <= 8 * 1024**2, "Payload too big")
            prefix = archive.stem + "/"
            parts = {}
            for item in members:
                key = item.filename.removeprefix(prefix)
                require(item.filename.startswith(prefix) and key and key not in parts and
                        item.compress_type == 0 and not item.is_dir(), "Unexpected ZIP member")
                parts[key] = bundle.read(item)
    require(parts.pop("SBOM.cdx.json") == data, "Detached SBOM mismatch")
    contents = parts.pop("CONTENTS.sha256")
    lines = lambda files: "".join(sha256(files[key]).hexdigest() + "  " + key + "\n"
                                  for key in sorted(files)).encode()
    require(lines({**parts, "SBOM.cdx.json": data}) == contents, "Inventory checksum mismatch")
    bom = json.loads(data)
    validator(directory).validate(bom)
    app = bom["metadata"]["component"]
    profile = json.loads(parts["manual-policy.json"])
    require(app["version"] == profile["version"] and profile["profile"] == "internal-test", "Unexpected profile")
    require(bom["services"][0]["endpoints"] == [profile["evaluationSource"]], "Unexpected service")
    props = {p["name"]: p["value"] for p in app["properties"]}
    require(sha256(lines(parts)).hexdigest() == props["geolab:payload-sha256"], "Aggregate digest mismatch")
    files = [v for v in bom["components"] if v["type"] == "file"]
    require([v["name"] for v in files] == sorted(parts), "Unexpected file inventory")
    for value in files:
        digest = sha256(parts[value["name"]]).hexdigest()
        require(value["hashes"] == [{"alg": "SHA-256", "content": digest}], "File digest mismatch")
    nodes = bom["components"] + bom["services"]
    refs = [node["bom-ref"] for node in nodes]
    require(len(set([app["bom-ref"], *refs])) == len(refs) + 1, "Duplicate BOM ref")
    require(bom["dependencies"] == [{"ref": app["bom-ref"], "dependsOn": refs}], "Incomplete graph")
    print("PASS CycloneDX 1.5 schema, detached BOM, full inventory, payload hashes and unique dependency refs")
    print("Version", app["version"], "payload", len(files), "external prerequisites",
          len(bom["components"]) - len(files), "services", len(bom["services"]))
    print("ZIP", expected.lower(), "SBOM", sha256(data).hexdigest())


if __name__ == "__main__":
    cli = argparse.ArgumentParser(description=__doc__)
    cli.add_argument("--archive", required=True, type=Path)
    cli.add_argument("--sha256", required=True)
    cli.add_argument("--schema-dir", required=True, type=Path)
    options = cli.parse_args()
    check(options.archive, options.sha256, options.schema_dir)
