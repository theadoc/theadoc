# /// script
# requires-python = ">=3.11"
# dependencies = ["numpy", "scipy", "trimesh", "scikit-image", "DracoPy", "fast-simplification", "rtree"]
# ///
"""Build the brain-atlas dataset from brainproject's brain.glb and manifest.json.

Usage: uv run scripts/brain-atlas/build.py <input-dir> [--out src/datasets/brain-atlas/files]

The input folder holds brain.glb and manifest.json at the pinned hashes below
(see doc/brain-atlas.md for how to fetch them). Output is deterministic.
"""
from __future__ import annotations

import argparse
import hashlib
import json
import math
import re
import shutil
import struct
import sys
from pathlib import Path

import DracoPy
import fast_simplification
import numpy as np
from scipy import ndimage
from scipy.spatial import cKDTree
from skimage import measure
import trimesh

PINNED = {
    "brain.glb": "76a49ea4526a4880613aec7a02756bd7301b0b9d0680d7cae33e197b672c5453",
    "manifest.json": "66c32355e02c3ba5fadf3b3bdb61b18c619162d6c5ee2083262e59bed4274d93",
}
SCOPE = ["cortex", "deep_grey", "diencephalon", "brainstem", "cerebellum", "ventricles", "white_matter", "tracts"]
# Triangle budget per category for the runtime mesh.
BUDGET = {"cortex": 120_000, "deep_grey": 16_000, "diencephalon": 20_000, "tracts": 30_000,
          "ventricles": 8_000, "white_matter": 16_000, "cerebellum": 16_000, "brainstem": 10_000}
MIN_TRIS = 300
ANCHORS = ["lateral-ventricle", "third-ventricle", "aqueduct-of-midbrain", "fourth-ventricle",
           "corpus-callosum", "midbrain", "pons", "medulla-oblongata"]
VOXEL = 0.75  # mm
SLICE_STEP = 4.0  # mm
RIBBON = 4.0  # mm, cortex ribbon depth assigned to the nearest cortex patch
SEED = 7


def log(*args):
    print(*args, file=sys.stderr, flush=True)


def slug(text: str) -> str:
    return re.sub(r"[^a-z0-9]+", "-", text.lower()).strip("-")


def clean_label(label: str) -> str:
    return re.sub(r"\s+", " ", label.replace("*", "")).strip()


# ---------------------------------------------------------------- decode

def quat_matrix(q):
    x, y, z, w = q
    return np.array([
        [1 - 2 * (y * y + z * z), 2 * (x * y - z * w), 2 * (x * z + y * w)],
        [2 * (x * y + z * w), 1 - 2 * (x * x + z * z), 2 * (y * z - x * w)],
        [2 * (x * z - y * w), 2 * (y * z + x * w), 1 - 2 * (x * x + y * y)],
    ])


def node_matrix(node):
    if "matrix" in node:
        return np.array(node["matrix"], dtype=float).reshape(4, 4).T
    m = np.eye(4)
    s = np.array(node.get("scale", [1, 1, 1]), dtype=float)
    m[:3, :3] = quat_matrix(node.get("rotation", [0, 0, 0, 1])) * s
    m[:3, 3] = node.get("translation", [0, 0, 0])
    return m


def read_glb(path: Path):
    data = path.read_bytes()
    assert data[:4] == b"glTF"
    json_len = struct.unpack_from("<I", data, 12)[0]
    gltf = json.loads(data[20:20 + json_len])
    bin_off = 20 + json_len
    bin_len = struct.unpack_from("<I", data, bin_off)[0]
    binary = data[bin_off + 8:bin_off + 8 + bin_len]
    parents = {}
    for i, node in enumerate(gltf["nodes"]):
        for c in node.get("children", []):
            parents[c] = i

    def world(i):
        m = node_matrix(gltf["nodes"][i])
        return world(parents[i]) @ m if i in parents else m

    parts = []
    for i, node in enumerate(gltf["nodes"]):
        if "mesh" not in node:
            continue
        ex = node.get("extras", {})
        mat = world(i)
        verts, faces = [], []
        base = 0
        for prim in gltf["meshes"][node["mesh"]]["primitives"]:
            draco = prim.get("extensions", {}).get("KHR_draco_mesh_compression")
            assert draco, "expected Draco primitives"
            view = gltf["bufferViews"][draco["bufferView"]]
            off = view.get("byteOffset", 0)
            mesh = DracoPy.decode(binary[off:off + view["byteLength"]])
            p = np.asarray(mesh.points, dtype=float).reshape(-1, 3)
            f = np.asarray(mesh.faces, dtype=np.int64).reshape(-1, 3)
            verts.append(p)
            faces.append(f + base)
            base += len(p)
        v = np.concatenate(verts)
        v = (np.c_[v, np.ones(len(v))] @ mat.T)[:, :3] * 1000.0  # metres -> mm
        parts.append({
            "label": clean_label(str(ex.get("bx_label", node.get("name", "")))),
            "side": ex.get("bx_side", "median"),
            "cat": ex.get("bx_cat", ""),
            "source": ex.get("bx_source", ""),
            "region": ex.get("bx_region", ""),
            "v": v,
            "f": np.concatenate(faces),
        })
    return parts


def weld(v, f):
    mesh = trimesh.Trimesh(v, f, process=False)
    mesh.merge_vertices(digits_vertex=4)
    mesh.remove_unreferenced_vertices()
    return np.asarray(mesh.vertices), np.asarray(mesh.faces)


def open_edge_ratio(f):
    e = np.sort(np.concatenate([f[:, [0, 1]], f[:, [1, 2]], f[:, [2, 0]]]), axis=1)
    _, counts = np.unique(e, axis=0, return_counts=True)
    return float((counts == 1).sum()) / max(1, len(counts))


# ---------------------------------------------------------------- frame

def centroid(parts, pred):
    pts = np.concatenate([p["v"] for p in parts if pred(p)])
    return (pts.min(0) + pts.max(0)) / 2


def anatomical_frame(parts):
    """RAS frame from landmarks: x right, y anterior, z superior (mm)."""
    up = centroid(parts, lambda p: p["label"] == "Paracentral gyrus and sulcus") - centroid(parts, lambda p: p["label"] == "Medulla oblongata")
    up /= np.linalg.norm(up)
    ant = centroid(parts, lambda p: p["label"].startswith("Superior frontal gyrus")) - centroid(parts, lambda p: p["label"] == "Lingual gyrus")
    ant -= up * ant.dot(up)
    ant /= np.linalg.norm(ant)
    left = centroid(parts, lambda p: p["side"] == "left") - centroid(parts, lambda p: p["side"] == "right")
    right = -left
    right -= up * right.dot(up) + ant * right.dot(ant)
    right /= np.linalg.norm(right)
    # Right-handed check: right x anterior = superior.
    assert np.cross(right, ant).dot(up) > 0.99
    rot = np.stack([right, ant, up])  # rows map world -> RAS
    brain = np.concatenate([p["v"] for p in parts if p["cat"] in ("cortex", "cerebellum", "brainstem")]) @ rot.T
    origin = (brain.min(0) + brain.max(0)) / 2
    return rot, origin


# ---------------------------------------------------------------- regions

def build_regions(parts, report):
    by_label = {}
    for p in parts:
        by_label.setdefault(p["label"], []).append(p)
    regions = []
    ids = set()
    for label in sorted(by_label):
        ps = by_label[label]
        cat = ps[0]["cat"]
        rid = slug(label)
        if rid in ids:
            rid = f"{slug(cat)}-{rid}"
        assert rid not in ids, rid
        ids.add(rid)
        sides = {}
        for p in ps:
            sides.setdefault(p["side"], []).append(p)
        merged = []
        for side in sorted(sides):
            v = np.concatenate([q["v"] for q in sides[side]])
            offs = np.cumsum([0] + [len(q["v"]) for q in sides[side]][:-1])
            f = np.concatenate([q["f"] + o for q, o in zip(sides[side], offs)])
            v, f = weld(v, f)
            merged.append({"side": side, "v": v, "f": f})
        sources = sorted({p["source"] for p in ps if p["source"]})
        tris = sum(len(m["f"]) for m in merged)
        openness = max(open_edge_ratio(m["f"]) for m in merged)
        regions.append({"id": rid, "label": label, "category": cat, "region": ps[0]["region"],
                        "sources": sources, "parts": merged,
                        # Cortex patches are open sheets; other meshes fill well by ray parity even with small gaps.
                        "solid": openness < (0.005 if cat == "cortex" else 0.1)})
        report.append(f"{cat:13} {rid:58} tris {tris:7d} open {openness:.4f}")
    return regions


COMPOSITES = [
    # id, label, member predicate
    ("thalamus", "Thalamus", lambda r: r["sources"] == ["Najdenovska 2018"]),
    ("amygdala", "Amygdala", lambda r: any(s.startswith("CIT168 amygdala") for s in r["sources"])),
    ("hypothalamus", "Hypothalamus", lambda r: any(s.startswith("Neudorfer") for s in r["sources"])),
    ("globus-pallidus", "Globus pallidus", lambda r: r["label"].startswith("Globus pallidus")),
]


def composites(regions):
    out = []
    for cid, label, pred in COMPOSITES:
        members = [r["id"] for r in regions if pred(r)]
        assert len(members) >= 2, cid
        out.append({"id": cid, "label": label, "category": next(r["category"] for r in regions if r["id"] == members[0]),
                    "members": members})
    return out


# ---------------------------------------------------------------- decimate

def decimate(regions):
    cat_tris = {}
    for r in regions:
        cat_tris[r["category"]] = cat_tris.get(r["category"], 0) + sum(len(p["f"]) for p in r["parts"])
    for r in regions:
        ratio = min(1.0, BUDGET[r["category"]] / cat_tris[r["category"]])
        for p in r["parts"]:
            n = len(p["f"])
            target = max(min(n, MIN_TRIS), int(n * ratio))
            if target >= n:
                p["dv"], p["df"] = p["v"], p["f"]
            else:
                dv, df = fast_simplification.simplify(p["v"].astype(np.float32), p["f"].astype(np.int32), 1 - target / n)
                p["dv"], p["df"] = np.asarray(dv, float), np.asarray(df, np.int64)
            assert len(p["dv"]) < 65535, r["id"]
            # Largest distance from (a sample of) the original vertices to the simplified surface.
            if target >= n:
                p["hausdorff"] = 0.0
            else:
                probe = p["v"][:: max(1, len(p["v"]) // 1500)]
                _, dist, _ = trimesh.proximity.closest_point(trimesh.Trimesh(p["dv"], p["df"], process=False), probe)
                p["hausdorff"] = float(dist.max())


# ---------------------------------------------------------------- sampling

def sample(v, f, count, rng):
    tri = v[f]
    area = 0.5 * np.linalg.norm(np.cross(tri[:, 1] - tri[:, 0], tri[:, 2] - tri[:, 0]), axis=1)
    if area.sum() == 0:
        return v[:1]
    idx = rng.choice(len(f), size=count, p=area / area.sum())
    r1, r2 = rng.random(count), rng.random(count)
    s = np.sqrt(r1)
    a, b, c = tri[idx, 0], tri[idx, 1], tri[idx, 2]
    return a * (1 - s)[:, None] + b * (s * (1 - r2))[:, None] + c * (s * r2)[:, None]


def surface_area(r):
    total = 0.0
    for p in r["parts"]:
        tri = p["v"][p["f"]]
        total += 0.5 * np.linalg.norm(np.cross(tri[:, 1] - tri[:, 0], tri[:, 2] - tri[:, 0]), axis=1).sum()
    return total


# ---------------------------------------------------------------- neighbours

def neighbours(regions, rng):
    pts = {}
    for r in regions:
        pts[r["id"]] = np.concatenate([sample(p["v"], p["f"], 600, rng) for p in r["parts"]])
    trees = {k: cKDTree(v) for k, v in pts.items()}
    lo = {k: v.min(0) for k, v in pts.items()}
    hi = {k: v.max(0) for k, v in pts.items()}
    out = {}
    for a in regions:
        ka = a["id"]
        found = []
        for b in regions:
            kb = b["id"]
            if ka == kb:
                continue
            gap = np.maximum(0, np.maximum(lo[ka] - hi[kb], lo[kb] - hi[ka]))
            if np.linalg.norm(gap) > 40:
                continue
            d = trees[kb].query(pts[ka][::3])[0].min()
            found.append((float(d), kb))
        found.sort()
        out[ka] = [{"id": k, "d": round(d, 1)} for d, k in found[:12]]
    return out


# ---------------------------------------------------------------- viewpoints

def view_dirs():
    dirs = []
    for x in (-1, 0, 1):
        for y in (-1, 0, 1):
            for z in (-1, 0, 1):
                if (x, y, z) != (0, 0, 0):
                    d = np.array([x, y, z], float)
                    dirs.append((d / np.linalg.norm(d), abs(x) + abs(y) + abs(z)))
    return dirs


def basis(d):
    up = np.array([0, 1.0, 0]) if abs(d[2]) > 0.9 else np.array([0, 0, 1.0])
    right = np.cross(up, d)
    right /= np.linalg.norm(right)
    up = np.cross(d, right)
    return right, up


RES = 160


def zbuffer(points, labels, d, extent):
    """Front-most label per pixel for an orthographic camera looking along -d."""
    right, up = basis(d)
    u = ((points @ right) / extent * 0.5 + 0.5) * RES
    v = ((points @ up) / extent * 0.5 + 0.5) * RES
    depth = points @ d
    ok = (u >= 0) & (u < RES) & (v >= 0) & (v < RES)
    pix = (v[ok].astype(int) * RES + u[ok].astype(int))
    order = np.lexsort((depth[ok], pix))
    pix_s = pix[order]
    last = np.r_[pix_s[1:] != pix_s[:-1], True]
    buf_label = np.full(RES * RES, -1, int)
    buf_depth = np.full(RES * RES, -np.inf)
    buf_label[pix_s[last]] = labels[ok][order][last]
    buf_depth[pix_s[last]] = depth[ok][order][last]
    return buf_label, buf_depth


def project_max(points, d, extent):
    right, up = basis(d)
    u = ((points @ right) / extent * 0.5 + 0.5) * RES
    v = ((points @ up) / extent * 0.5 + 0.5) * RES
    depth = points @ d
    ok = (u >= 0) & (u < RES) & (v >= 0) & (v < RES)
    pix = (v[ok].astype(int) * RES + u[ok].astype(int))
    out = np.full(RES * RES, -np.inf)
    np.maximum.at(out, pix, depth[ok])
    return out


def viewpoints(regions, comps, rng, report):
    index = {r["id"]: i for i, r in enumerate(regions)}
    samples = []
    for i, r in enumerate(regions):
        n = int(np.clip(surface_area(r) * 4, 2000, 60000))
        for p in r["parts"]:
            pts = sample(p["v"], p["f"], max(1000, n // len(r["parts"])), rng)
            samples.append((pts, np.full(len(pts), i), p["side"]))
    allpts = np.concatenate([s[0] for s in samples])
    alllab = np.concatenate([s[1] for s in samples])
    allside = np.concatenate([np.full(len(s[0]), s[2]) for s in samples])
    extent = np.abs(allpts).max() * 1.05
    shell_cats = {"cortex", "cerebellum"}
    is_shell = np.array([regions[i]["category"] in shell_cats for i in range(len(regions))])
    is_anchor = np.array([r["id"] in ANCHORS for r in regions])
    dirs = view_dirs()
    hemis = {"both": np.ones(len(allpts), bool),
             "left": allside != "right",
             "right": allside != "left"}
    buffers = {}
    for di, (d, _) in enumerate(dirs):
        for hemi, keep in hemis.items():
            sel_a = keep & is_anchor[alllab]
            sel_s = keep & is_shell[alllab]
            buffers[di, hemi, "anchor"] = zbuffer(allpts[sel_a], alllab[sel_a], d, extent)
            buffers[di, hemi, "shell"] = zbuffer(allpts[sel_s], alllab[sel_s], d, extent)
    out = {}
    targets = [(r["id"], [index[r["id"]]], r["category"]) for r in regions]
    targets += [(c["id"], [index[m] for m in c["members"]], c["category"]) for c in comps]
    for tid, members, cat in targets:
        shell_target = cat in shell_cats
        mask = np.isin(alllab, members)
        scored = []
        for di, (d, weight) in enumerate(dirs):
            for hemi, keep in hemis.items():
                if hemi != "both" and not shell_target:
                    continue
                tsel = mask & keep
                if tsel.sum() == 0:
                    continue
                tdepth = project_max(allpts[tsel], d, extent)
                tpix = np.isfinite(tdepth)
                total = int(tpix.sum())
                if total == 0:
                    continue
                kind = "shell" if shell_target else "anchor"
                blab, bdep = buffers[di, hemi, kind]
                own = np.isin(blab, members)
                hidden = tpix & ~own & (bdep > tdepth + 0.5)
                frac = hidden.sum() / total
                score = total * (1 - (0.9 if shell_target else 0.5) * frac)
                score *= {1: 1.15, 2: 1.05, 3: 1.0}[weight]
                if hemi != "both":
                    # Medial views must look at the kept hemisphere from the midline side.
                    side_ok = (hemi == "left" and d[0] > 0) or (hemi == "right" and d[0] < 0)
                    score *= 1.1 if side_ok else 0.0
                fade = []
                if shell_target and hidden.any():
                    occ, counts = np.unique(blab[hidden], return_counts=True)
                    fade = [regions[o]["id"] for o, c in zip(occ, counts) if o >= 0 and c > 0.05 * total]
                scored.append((score, di, hemi, fade))
        scored.sort(key=lambda s: -s[0])
        best = scored[0]
        alt = next((s for s in scored[1:] if dirs[s[1]][0].dot(dirs[best[1]][0]) < 0.5), scored[min(1, len(scored) - 1)])
        views = []
        for s in (best, alt):
            d = dirs[s[1]][0]
            up = [0, 1, 0] if abs(d[2]) > 0.9 else [0, 0, 1]
            views.append({"dir": [round(float(x), 4) for x in d], "up": up, "hemi": s[2], "fade": s[3]})
        out[tid] = views
    report.append(f"viewpoints computed for {len(out)} targets")
    return out


# ---------------------------------------------------------------- volume

def fill_parity(v, f, grid_lo, shape):
    """Voxels inside a closed mesh by vertical-ray parity (x/y grid, z intervals)."""
    out = np.zeros(shape, bool)
    tri = (v[f] - grid_lo) / VOXEL - 0.5  # voxel-centre coordinates
    x0 = np.floor(tri[:, :, 0].min(1)).astype(int) + 1
    x1 = np.floor(tri[:, :, 0].max(1)).astype(int)
    y0 = np.floor(tri[:, :, 1].min(1)).astype(int) + 1
    y1 = np.floor(tri[:, :, 1].max(1)).astype(int)
    nx, ny = np.maximum(0, x1 - x0 + 1), np.maximum(0, y1 - y0 + 1)
    counts = nx * ny
    keep = counts > 0
    if not keep.any():
        return out
    ti = np.repeat(np.nonzero(keep)[0], counts[keep])
    local = np.arange(len(ti)) - np.repeat(np.cumsum(counts[keep]) - counts[keep], counts[keep])
    gx = x0[ti] + local % nx[ti]
    gy = y0[ti] + local // nx[ti]
    a, b, c = tri[ti, 0], tri[ti, 1], tri[ti, 2]
    det = (b[:, 1] - c[:, 1]) * (a[:, 0] - c[:, 0]) + (c[:, 0] - b[:, 0]) * (a[:, 1] - c[:, 1])
    nz = np.abs(det) > 1e-12
    det = np.where(nz, det, 1)
    l1 = ((b[:, 1] - c[:, 1]) * (gx - c[:, 0]) + (c[:, 0] - b[:, 0]) * (gy - c[:, 1])) / det
    l2 = ((c[:, 1] - a[:, 1]) * (gx - c[:, 0]) + (a[:, 0] - c[:, 0]) * (gy - c[:, 1])) / det
    l3 = 1 - l1 - l2
    inside = nz & (l1 >= 0) & (l2 >= 0) & (l3 > 0)
    z = l1 * a[:, 2] + l2 * b[:, 2] + l3 * c[:, 2]
    gx, gy, z = gx[inside], gy[inside], z[inside]
    ok = (gx >= 0) & (gx < shape[0]) & (gy >= 0) & (gy < shape[1])
    gx, gy, z = gx[ok], gy[ok], z[ok]
    col = gx * shape[1] + gy
    order = np.lexsort((z, col))
    col, z = col[order], z[order]
    starts = np.r_[0, np.nonzero(col[1:] != col[:-1])[0] + 1]
    ends = np.r_[starts[1:], len(col)]
    for s, e in zip(starts, ends):
        if (e - s) % 2:
            continue  # not closed along this ray
        cx, cy = divmod(int(col[s]), shape[1])
        zs = z[s:e]
        for k in range(0, len(zs), 2):
            z0 = max(0, int(math.ceil(zs[k])))
            z1 = min(shape[2] - 1, int(math.floor(zs[k + 1])))
            if z1 >= z0:
                out[cx, cy, z0:z1 + 1] = True
    return out


def rasterize_surface(v, f, grid_lo, shape, rng):
    tri = v[f]
    area = 0.5 * np.linalg.norm(np.cross(tri[:, 1] - tri[:, 0], tri[:, 2] - tri[:, 0]), axis=1)
    n = int(area.sum() / (VOXEL * VOXEL) * 6) + 100
    pts = sample(v, f, n, rng)
    idx = np.floor((pts - grid_lo) / VOXEL).astype(int)
    ok = np.all((idx >= 0) & (idx < shape), axis=1)
    return idx[ok]


PAINT = ["white_matter", "tracts", "cerebellum", "brainstem", "cortex", "diencephalon", "deep_grey", "ventricles"]


def label_volume(regions, rng, report):
    allv = np.concatenate([p["v"] for r in regions for p in r["parts"]])
    lo = allv.min(0) - 3
    hi = allv.max(0) + 3
    shape = tuple(np.ceil((hi - lo) / VOXEL).astype(int))
    report.append(f"volume {shape} voxels at {VOXEL} mm")
    vol = np.zeros(shape, np.uint16)  # 0 outside, 1 unlabelled tissue, k+2 region k
    surface = np.zeros(shape, bool)
    cortex_surface = np.full(shape, 0, np.uint16)
    order = sorted(range(len(regions)), key=lambda i: (PAINT.index(regions[i]["category"]),
                                                          0 if regions[i]["id"] == "white-matter-of-telencephalon" else 1))
    for i in order:
        r = regions[i]
        for p in r["parts"]:
            idx = rasterize_surface(p["v"], p["f"], lo, shape, rng)
            surface[idx[:, 0], idx[:, 1], idx[:, 2]] = True
            if r["category"] == "cortex" and not r["solid"]:
                cortex_surface[idx[:, 0], idx[:, 1], idx[:, 2]] = i + 2
            if r["solid"]:
                inside = fill_parity(p["v"], p["f"], lo, shape)
                vol[inside] = i + 2
    mask = ndimage.binary_closing(surface | (vol > 0), structure=ndimage.generate_binary_structure(3, 1), iterations=3)
    mask = ndimage.binary_fill_holes(mask)
    has_cortex = cortex_surface > 0
    dist, (ix, iy, iz) = ndimage.distance_transform_edt(~has_cortex, sampling=VOXEL, return_indices=True)
    free = mask & (vol == 0)
    ribbon = free & (dist <= RIBBON)
    vol[ribbon] = cortex_surface[ix[ribbon], iy[ribbon], iz[ribbon]]
    vol[mask & (vol == 0)] = 1
    return vol, lo


# ---------------------------------------------------------------- slices

AXES = {  # plane axis index, (horizontal axis, flip), (vertical axis, flip)
    # Coronal and axial use the radiological convention: the patient's left is on screen right.
    "coronal": (1, (0, True), (2, True)),
    "axial": (2, (0, True), (1, True)),
    "sagittal": (0, (1, True), (2, True)),  # anterior on the left
}


def contours_d(mask, lo_h, lo_v, flip_h, flip_v, width, height):
    pad = np.pad(mask.astype(float), 1)
    pad = ndimage.gaussian_filter(pad, 0.6)
    parts = []
    for c in measure.find_contours(pad, 0.5):
        c = measure.approximate_polygon(c, tolerance=0.35)
        if len(c) < 4:
            continue
        hcoord = (c[:, 0] - 1 + 0.5) * VOXEL + lo_h
        vcoord = (c[:, 1] - 1 + 0.5) * VOXEL + lo_v
        x = width - hcoord if flip_h else hcoord
        y = height - vcoord if flip_v else vcoord
        pts = " ".join(f"{a:.1f} {b:.1f}" for a, b in zip(x, y))
        parts.append(f"M{pts}Z")
    return "".join(parts)


def slices(vol, lo, regions, out_dir, debug_dir, report):
    index = {"axes": {}, "regions": {}}
    ids = ["", "tissue"] + [r["id"] for r in regions]
    areas = {}
    voxel_area = VOXEL * VOXEL
    (out_dir / "slices").mkdir(parents=True, exist_ok=True)
    total_bytes = 0
    for axis, (plane, (ha, fh), (va, fv)) in AXES.items():
        n = vol.shape[plane]
        width = vol.shape[ha] * VOXEL
        height = vol.shape[va] * VOXEL
        tissue_any = (vol > 0).any(axis=tuple(a for a in range(3) if a != plane))
        first, last = np.nonzero(tissue_any)[0][[0, -1]]
        step = int(round(SLICE_STEP / VOXEL))
        entries = []
        for k, s in enumerate(range(first + step // 2, last, step)):
            img = np.take(vol, s, axis=plane)
            if ha > va:  # np.take keeps remaining axes in order; make rows = horizontal axis
                img = img.T
            paths = []
            tissue = img > 0
            if tissue.sum() < 40:
                continue
            paths.append(f'<path data-region="tissue" d="{contours_d(tissue, 0, 0, fh, fv, width, height)}"/>')
            for lab in np.unique(img):
                if lab < 2:
                    continue
                m = img == lab
                area = m.sum() * voxel_area
                if area < 4:
                    continue
                rid = ids[lab]
                d = contours_d(m, 0, 0, fh, fv, width, height)
                if d:
                    paths.append(f'<path data-region="{rid}" d="{d}"/>')
                    areas.setdefault(rid, []).append((float(area), axis, len(entries)))
            name = f"{axis}-{len(entries):03d}.svg"
            svg = (f'<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 {width:.1f} {height:.1f}" '
                   f'fill-rule="evenodd">{"".join(paths)}</svg>')
            (out_dir / "slices" / name).write_text(svg)
            total_bytes += len(svg)
            pos = float(lo[plane] + (s + 0.5) * VOXEL)
            entries.append({"file": f"slices/{name}", "pos": round(pos, 1)})
            if debug_dir and k % 6 == 0:
                from skimage import io
                rng = np.random.default_rng(1)
                colors = rng.integers(40, 255, (len(ids), 3)).astype(np.uint8)
                colors[0] = 0
                colors[1] = 90
                io.imsave(debug_dir / f"{axis}-{len(entries) - 1:03d}.png", colors[img.T[::-1] if fv else img.T], check_contrast=False)
        index["axes"][axis] = {"width": round(width, 1), "height": round(height, 1), "slices": entries,
                               "outline": None}
        report.append(f"{axis}: {len(entries)} slices")
    # Locator outlines: the mid-sagittal tissue outline (for coronal/axial) and mid-axial (for sagittal).
    for axis, other in (("coronal", "sagittal"), ("axial", "sagittal"), ("sagittal", "axial")):
        plane, (ha, fh), (va, fv) = AXES[other]
        img = np.take(vol, vol.shape[plane] // 2, axis=plane)
        if ha > va:
            img = img.T
        w, h = vol.shape[ha] * VOXEL, vol.shape[va] * VOXEL
        p_axis = AXES[axis][0]
        vertical_line = ha == p_axis  # the slice plane shows up as a vertical line in the locator
        span, flip = (w, fh) if vertical_line else (h, fv)
        index["axes"][axis]["locator"] = {"view": other, "width": round(w, 1), "height": round(h, 1),
                                          "d": contours_d(img > 0, 0, 0, fh, fv, w, h),
                                          "line": "vertical" if vertical_line else "horizontal"}
        for e in index["axes"][axis]["slices"]:
            t = e["pos"] - float(lo[p_axis]) + 0.5 * VOXEL - 0.5 * VOXEL
            e["at"] = round(span - t if flip else t, 1)
    for rid, items in areas.items():
        items.sort(reverse=True)
        best = {}
        for area, axis, i in items:
            if axis not in best:
                best[axis] = [i, round(area)]
        index["regions"][rid] = best
    index["origin"] = [round(float(x), 2) for x in lo]
    index["voxel"] = VOXEL
    report.append(f"slice SVG bytes {total_bytes}")
    return index


# ---------------------------------------------------------------- write

def write_mesh(regions, path):
    verts, idx = [], []
    v0 = i0 = 0
    for r in regions:
        r["mesh"] = []
        for p in r["parts"]:
            verts.append(p["dv"])
            idx.append(p["df"].astype(np.uint16).ravel())
            r["mesh"].append({"side": p["side"], "v0": v0, "vn": len(p["dv"]), "i0": i0, "in": int(p["df"].size)})
            v0 += len(p["dv"])
            i0 += int(p["df"].size)
    v = np.concatenate(verts)
    offset = (v.min(0) + v.max(0)) / 2
    scale = float(np.abs(v - offset).max() / 32767)
    q = np.round((v - offset) / scale).astype(np.int16)
    ind = np.concatenate(idx)
    with open(path, "wb") as fh:
        fh.write(b"BRM1")
        fh.write(struct.pack("<II", len(q), len(ind)))
        fh.write(struct.pack("<3ff", *offset, scale))
        fh.write(q.tobytes())
        fh.write(ind.astype("<u2").tobytes())
    return len(q), len(ind)


def r1(x):
    return [round(float(a), 1) for a in x]


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("input", type=Path)
    ap.add_argument("--out", type=Path, default=Path("src/datasets/brain-atlas/files"))
    ap.add_argument("--debug", type=Path, default=Path(".cache/brain-atlas/debug"))
    args = ap.parse_args()
    for name, digest in PINNED.items():
        got = hashlib.sha256((args.input / name).read_bytes()).hexdigest()
        if got != digest:
            sys.exit(f"{name}: sha256 {got} does not match the pinned {digest}")
    rng = np.random.default_rng(SEED)
    report = []
    log("decoding")
    parts = [p for p in read_glb(args.input / "brain.glb") if p["cat"] in SCOPE]
    rot, origin = anatomical_frame(parts)
    for p in parts:
        p["v"] = p["v"] @ rot.T - origin
    regions = build_regions(parts, report)
    comps = composites(regions)
    log(f"{len(regions)} regions, {len(comps)} composites; decimating")
    decimate(regions)
    log("neighbours")
    nbrs = neighbours(regions, rng)
    for c in comps:
        member_set = set(c["members"])
        best = {}
        for m in c["members"]:
            for n in nbrs[m]:
                if n["id"] not in member_set:
                    best[n["id"]] = min(best.get(n["id"], 1e9), n["d"])
        nbrs[c["id"]] = [{"id": k, "d": d} for k, d in sorted(best.items(), key=lambda kv: kv[1])[:12]]
    log("viewpoints")
    views = viewpoints(regions, comps, rng, report)
    log("volume")
    vol, lo = label_volume(regions, rng, report)
    if args.out.exists():
        shutil.rmtree(args.out)
    args.out.mkdir(parents=True)
    if args.debug.exists():
        shutil.rmtree(args.debug)
    args.debug.mkdir(parents=True)
    log("slices")
    slice_index = slices(vol, lo, regions, args.out, args.debug, report)
    nv, ni = write_mesh(regions, args.out / "mesh.bin")
    report.append(f"mesh: {nv} vertices, {ni // 3} triangles")
    index = {r["id"]: i for i, r in enumerate(regions)}

    def centre(r):
        side = next((p for p in r["parts"] if p["side"] == "left"), r["parts"][0])
        v = side["v"]
        return (v.min(0) + v.max(0)) / 2

    def describe(r):
        allv = np.concatenate([p["v"] for p in r["parts"]])
        return {"centroid": r1(centre(r)), "bbox": [r1(allv.min(0)), r1(allv.max(0))],
                "area": round(surface_area(r))}

    out_regions = []
    for r in regions:
        rec = {"id": r["id"], "label": r["label"], "category": r["category"], "region": r["region"],
               "sources": r["sources"], "sides": [p["side"] for p in r["parts"]], "mesh": r["mesh"],
               **describe(r), "neighbours": nbrs[r["id"]], "views": views[r["id"]],
               "slices": slice_index["regions"].get(r["id"], {})}
        out_regions.append(rec)
        hd = max(p["hausdorff"] for p in r["parts"])
        if hd > 1.5:
            report.append(f"warning: {r['id']} decimation error {hd:.2f} mm")
    for c in comps:
        members = [regions[index[m]] for m in c["members"]]
        allv = np.concatenate([p["v"] for m in members for p in m["parts"]])
        left = np.concatenate([p["v"] for m in members for p in m["parts"] if p["side"] != "right"])
        slices_best = {}
        for m in c["members"]:
            for axis, (i, area) in slice_index["regions"].get(m, {}).items():
                if area > slices_best.get(axis, (0, 0))[1]:
                    slices_best[axis] = [i, area]
        out_regions.append({"id": c["id"], "label": c["label"], "category": c["category"], "region": members[0]["region"],
                            "sources": sorted({s for m in members for s in m["sources"]}),
                            "sides": sorted({p["side"] for m in members for p in m["parts"]}),
                            "members": c["members"], "centroid": r1((left.min(0) + left.max(0)) / 2),
                            "bbox": [r1(allv.min(0)), r1(allv.max(0))], "area": round(sum(surface_area(m) for m in members)),
                            "neighbours": nbrs[c["id"]], "views": views[c["id"]], "slices": slices_best})
    del slice_index["regions"]
    (args.out / "slices" / "index.json").write_text(json.dumps(slice_index, separators=(",", ":")))
    atlas = {"version": 1, "frame": "RAS mm", "anchors": ANCHORS, "mesh": {"file": "mesh.bin", "vertices": nv, "indices": ni},
             "regions": out_regions}
    (args.out / "regions.json").write_text(json.dumps(atlas, separators=(",", ":")))
    total = sum(f.stat().st_size for f in args.out.rglob("*") if f.is_file())
    report.append(f"dataset bytes {total}")
    (args.debug / "report.txt").write_text("\n".join(report) + "\n")
    log("\n".join(line for line in report if not line.startswith(tuple(SCOPE))))


if __name__ == "__main__":
    main()
