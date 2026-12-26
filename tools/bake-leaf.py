"""Shrinks the Meshy leaf (about 40 MB) to something a phone can fetch on the road.

    py tools/bake-leaf.py path/to/leaf.glb path/to/picture.jpg

Writes public/leaf.bin (mesh), public/leaf.webp (colour) and the app icons.
leaf.bin: uint32 vertex count, uint32 index count, then 16 bytes per vertex
(int16 x y z pad, int8 nx ny nz pad, uint16 u v), then uint16 indices.
"""
import io, json, struct, sys
from pathlib import Path
import numpy as np
from PIL import Image

out = Path(__file__).resolve().parent.parent / "public"
raw = Path(sys.argv[1]).read_bytes()
n = struct.unpack_from("<I", raw, 12)[0]
doc = json.loads(raw[20:20 + n])
blob = raw[28 + n:]

def view(i):
    v = doc["bufferViews"][i]
    return blob[v.get("byteOffset", 0):v.get("byteOffset", 0) + v["byteLength"]]

def accessor(i):
    a = doc["accessors"][i]
    kind = {5123: "<u2", 5125: "<u4", 5126: "<f4"}[a["componentType"]]
    width = {"SCALAR": 1, "VEC2": 2, "VEC3": 3}[a["type"]]
    return np.frombuffer(view(a["bufferView"]), kind, a["count"] * width, a.get("byteOffset", 0)).reshape(-1, width)

prim = doc["meshes"][0]["primitives"][0]
pos, nor, uv = (accessor(prim["attributes"][k]) for k in ("POSITION", "NORMAL", "TEXCOORD_0"))
idx = accessor(prim["indices"]).ravel()
assert len(pos) < 65536
centre = (pos.max(0) + pos.min(0)) / 2
pos = (pos - centre) / np.abs(pos - centre).max()
v = np.zeros(len(pos), [("p", "<i2", 4), ("n", "i1", 4), ("t", "<u2", 2)])
v["p"][:, :3] = np.round(pos * 32767)
v["n"][:, :3] = np.round(nor * 127)
v["t"] = np.round(np.clip(uv, 0, 1) * 65535)
(out / "leaf.bin").write_bytes(struct.pack("<II", len(v), len(idx)) + v.tobytes() + idx.astype("<u2").tobytes())

tex = doc["textures"][doc["materials"][0]["pbrMetallicRoughness"]["baseColorTexture"]["index"]]["source"]
img = Image.open(io.BytesIO(view(doc["images"][tex]["bufferView"]))).convert("RGB")
print("texture", img.size, "extent", np.ptp(pos, 0))
img.resize((1024, 1024), Image.LANCZOS).save(out / "leaf.webp", quality=82)

if len(sys.argv) > 2:
    pic = Image.open(sys.argv[2]).convert("RGB")
    s = min(pic.size); x = (pic.width - s) // 2
    pic = pic.crop((x, 0, x + s, s))
    for size, name in ((512, "icon-512.png"), (180, "icon-180.png"), (32, "icon-32.png")):
        pic.resize((size, size), Image.LANCZOS).save(out / name)
for f in sorted(out.glob("leaf.*")) + sorted(out.glob("icon*")):
    print(f.name, round(f.stat().st_size / 1024), "KB")
