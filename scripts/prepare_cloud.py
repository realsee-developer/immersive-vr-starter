"""Convert an E57 scan into compact point-cloud files for the web.

Usage:
    python tools/prepare_cloud.py <input.e57> <output_dir>
Needs numpy, scipy, pye57.

Steps:
  1. merge all scans in world space, drop stray points and sky-coloured fringe;
  2. per-point local geometry (16 nearest neighbours, PCA):
       - drop "mixed pixel" points that float between a foreground edge and the
         background (much sparser than their neighbours);
       - flatten points on planar surfaces onto their local plane;
       - snap points near a crease onto the closest neighbouring plane, so wall
         lines and object edges come out straight;
  3. classify each point for sampling (flat surface / edge / foliage) and by
     meaning (semantic class), with normals turned towards the scanner that
     recorded the point:
       0 floor    faces up, near the floor under that scanner
       1 wall     vertical and part of a surface over WALL_SPAN tall
       2 ceiling  faces down, well above that scanner
       3 object   everything else that is not foliage (furniture, steps, ...)
       4 foliage
     plus an edge strength 0..1 (creases and open boundaries);
  4. downsample with a different spacing per class (edges keep the most
     points):
       - flat surfaces facing one of the building's main directions (walls,
         floors, ceilings) are resampled onto a regular square grid aligned
         with the walls, so they read as neat rows of dots;
       - other surfaces and edges keep one averaged point per voxel;
       - foliage keeps a random point per voxel (organic, no pattern);
     colours are averaged per cell;
  5. split into storeys: per 0.5 m plan cell, the upper storey starts just
     below that cell's upper floor (the guest wing is a split level, so one
     cut height for the whole house would slice through rooms);
  6. hide the scattered fringe around the scene: everything outside the
     building's footprint, sparse neighbourhoods (thin tree tops, stray scan
     fragments) and pieces not connected to the main body;
  7. trace the walls (walls.json): wall points facing one of the building's
     main directions, per storey, grouped into planes and cut into runs, give
     one segment per wall face with its bottom and top height;
  8. convert to three.js axes (Y up, metres, origin at the courtyard tree),
     sort along a Morton curve and write gzip-compressed files.

File layout "PCB3" (gzip-compressed as a whole, little endian):
    char[4]   magic "PCB3"
    uint32    point count N
    float32x3 bbox min (three.js coords)
    float32x3 bbox max
    uint8     6 planes of N bytes: x hi, x lo, y hi, y lo, z hi, z lo
              (uint16 positions quantised 0..65535 across the bbox)
    uint8     3 planes of N bytes: red, green, blue
    uint8     N classes: bits 0-2 semantic class (0 floor, 1 wall, 2 ceiling,
              3 object, 4 foliage), bits 3-4 sampling class (0 flat, 1 edge,
              2 foliage; used by look 1, the round-5 shader), bits 5-6 the
              axis + 1 a grid point's surface faces (0 = not on a grid),
              bit 7 storey (0 = 1F, 1 = 2F)
    uint8     N edge strengths (0..255, 16 levels)
Magic "PCB3". Byte planes compress far better than interleaved values.
"""
import gzip
import json
import os
import struct
import sys
from pathlib import Path

import numpy as np
import pye57
from scipy import ndimage
from scipy.spatial import cKDTree

# Tree trunk at ground level, in E57 coordinates (metres, Z up).
ORIGIN = np.array([6.38, -6.47, -2.07], dtype=np.float64)

# Sample spacing (m) per class: flat (grid pitch), edge, foliage.
# Keep POINT_SIZE in src/cloud.ts in step with the flat pitch.
VOXELS = {
    "cloud.bin": (0.030, 0.022, 0.050),
    "cloud_mobile.bin": (0.060, 0.040, 0.090),
}
K = 16                 # neighbours for local geometry
FLAT_SV = 0.008        # surface variation below this = planar neighbourhood
CREASE_SV = 0.05       # above this = crease / corner
BOUNDARY = 0.45        # centroid offset / spacing above this = open boundary
COLOR_EDGE = 50.0      # luminance std (0..255) among neighbours
OUTLIER = 2.0          # spacing / neighbours' spacing above this = stray point
SNAP_MAX = 0.015       # max distance (m) an edge point is moved onto a plane
AXIS_DOT = 0.95        # |normal . axis| above this = plane faces a main direction
# Semantic classes. Heights are relative to the scanner that saw the point;
# here the scanner head stands 1.12 m above the floor (median over 49 stations).
FLOOR_REL = -1.12      # floor height under a scanner (m)
FLOOR_TOL = 0.30       # up-facing points up to this far above it are floor
CEIL_MIN = 0.50        # down-facing points at least this far above the scanner
UP_DOT = 0.85          # |normal.y| above this = horizontal surface
WALL_DOT = 0.30        # |normal.y| below this = vertical surface
WALL_CELL = 0.10       # plan cells (m) for the wall height test
WALL_SPAN = 1.50       # vertical surfaces spanning more than this are walls
SEM = ("floor", "wall", "ceiling", "object", "foliage")
# Fringe removal (counts refer to the desktop sampling).
FOOT_CELL, FOOT_MIN = 0.5, 300   # footprint: 0.5 m columns holding >= 300 points
DENSE_CELL = 0.25                # 3D cells; density is counted over 5x5x5 of them
DENSE_MIN = 300                  # points within that 1.25 m cube
PIECE_MIN = 5000                 # smaller unconnected pieces are dropped
# Storeys (three.js heights, metres).
STOREY_CELL = 0.5     # plan cells for the split height
UPPER_MIN = 2.3       # floor points above this belong to an upper floor
STOREY_GAP = 0.12     # the upper storey starts this far below its floor
# Wall outlines (full-resolution wall points).
WALL_AXIS = 0.9       # |normal . main direction| above this
WALL_BIN = 0.01       # plane offset histogram (m)
WALL_PEAK = 400       # points per bin (smoothed) for a wall plane
WALL_BAND = 0.035     # points this close to a plane belong to it
WALL_RUN_CELL = 0.05  # cells along the wall
WALL_RUN_MIN = 15     # points in a cell, spanning at least WALL_RUN_SPAN m
WALL_RUN_SPAN = 0.8
WALL_RUN_GAP = 0.30   # gaps up to this are bridged
WALL_LEN_MIN = 0.45   # shorter runs are dropped
def load(path):
    """Points, colours, scan index per point and the scanner positions."""
    e = pye57.E57(str(path))
    pts, cols, sid, scanners = [], [], [], []
    for i in range(e.scan_count):
        d = e.read_scan(i, colors=True, ignore_missing_fields=True, transform=True)
        pts.append(np.c_[d["cartesianX"], d["cartesianY"], d["cartesianZ"]])
        cols.append(np.c_[d["colorRed"], d["colorGreen"], d["colorBlue"]])
        sid.append(np.full(len(pts[-1]), i, np.int16))
        scanners.append(e.get_header(i).translation)
    return (np.vstack(pts).astype(np.float64), np.vstack(cols).astype(np.uint8),
            np.concatenate(sid), np.array(scanners, np.float64))


def clean(p, c, sid):
    n0 = len(p)
    # 1. Keep the dense core of the scene.
    lo, hi = np.percentile(p, 0.3, 0), np.percentile(p, 99.7, 0)
    keep = np.all((p >= lo) & (p <= hi), 1)
    p, c, sid = p[keep], c[keep], sid[keep]
    # 2. Remove isolated points: 25 cm cells holding very few points.
    cell = np.floor(p / 0.25).astype(np.int32)
    _, inv, cnt = np.unique(cell, axis=0, return_inverse=True, return_counts=True)
    keep = cnt[inv.ravel()] >= 12
    p, c, sid = p[keep], c[keep], sid[keep]
    # 3. Sky colour bleeding onto roof / fence edges (light, clearly blue).
    ci = c.astype(np.int16)
    sky = (ci[:, 2] > ci[:, 0] + 30) & (ci[:, 2] > ci[:, 1] + 8) & (ci.sum(1) > 330)
    p, c, sid = p[~sky], c[~sky], sid[~sky]
    print(f"clean: {n0:,} -> {len(p):,} points (sky fringe removed: {sky.sum():,})")
    return p, c, sid


def to_three(p):
    q = p - ORIGIN
    return np.c_[q[:, 0], q[:, 2], -q[:, 1]]


def is_leaf(c):
    ci = c.astype(np.int16)
    return (ci[:, 1] - np.maximum(ci[:, 0], ci[:, 2])) > 6


def refine(p, c, chunk=400_000):
    """Local-geometry pass. Returns refined points, colours and class per point."""
    n = len(p)
    tree = cKDTree(p)
    cf = c.astype(np.float32)
    lum = 0.299 * cf[:, 0] + 0.587 * cf[:, 1] + 0.114 * cf[:, 2]
    sv = np.empty(n, np.float32)      # surface variation l0 / (l0 + l1 + l2)
    spacing = np.empty(n, np.float32)
    bnd = np.empty(n, np.float32)
    cstd = np.empty(n, np.float32)
    normal = np.empty((n, 3), np.float32)
    mean = np.empty((n, 3), np.float64)
    for s in range(0, n, chunk):
        e = min(n, s + chunk)
        d, idx = tree.query(p[s:e], k=K, workers=-1)
        nb = p[idx]
        mu = nb.mean(1)
        x = nb - mu[:, None]
        w, v = np.linalg.eigh(np.einsum("mki,mkj->mij", x, x) / K)
        sv[s:e] = w[:, 0] / np.maximum(w.sum(1), 1e-12)
        normal[s:e] = v[:, :, 0]
        mean[s:e] = mu
        spacing[s:e] = d[:, 1:].mean(1)
        bnd[s:e] = np.linalg.norm(p[s:e] - mu, axis=1) / np.maximum(spacing[s:e], 1e-6)
        cstd[s:e] = lum[idx].std(1)

    leaf = is_leaf(c)
    out = p.copy()
    outlier = np.zeros(n, bool)
    for s in range(0, n, chunk):
        e = min(n, s + chunk)
        _, idx = tree.query(p[s:e], k=K, workers=-1)
        # Stray "mixed pixel" points: far sparser than their own neighbours.
        ratio = spacing[s:e] / np.maximum(spacing[idx[:, 1:]].mean(1), 1e-6)
        outlier[s:e] = (ratio > OUTLIER) & ~leaf[s:e]
        # Planar points: project onto the local plane.
        q = p[s:e]
        flat = (sv[s:e] < FLAT_SV) & ~leaf[s:e]
        off = np.einsum("ij,ij->i", q - mean[s:e], normal[s:e])
        out[s:e][flat] -= off[flat, None] * normal[s:e][flat]
        # Points off a plane (creases): snap onto the nearest planar neighbour's plane.
        crease = (sv[s:e] >= FLAT_SV) & ~leaf[s:e]
        nj, mj = normal[idx], mean[idx]                      # (m, K, 3)
        dist = np.einsum("mkj,mkj->mk", q[:, None] - mj, nj)  # signed
        dist = np.where(sv[idx] < FLAT_SV, dist, np.inf)
        best = np.argmin(np.abs(dist), 1)
        r = np.arange(e - s)
        dbest = dist[r, best]
        snap = crease & (np.abs(dbest) < SNAP_MAX)
        out[s:e][snap] -= dbest[snap, None] * nj[r, best][snap]

    # Colour edges count only off planes; on a flat wall they stay on the grid.
    edge = ~leaf & ((sv > CREASE_SV) | (bnd > BOUNDARY) | ((cstd > COLOR_EDGE) & (sv >= FLAT_SV)))
    kind = np.where(leaf, 2, np.where(edge, 1, 0)).astype(np.uint8)
    # Edge strength for the shader: creases and open boundaries, 0..1.
    strength = np.clip(np.maximum((sv - FLAT_SV) / (3 * CREASE_SV - FLAT_SV),
                                  (bnd - 0.3) / 0.5), 0, 1)
    strength[leaf] = 0
    keep = ~outlier
    print(f"refine: removed {outlier.sum():,} stray points; "
          f"flat {np.mean(kind[keep] == 0):.0%}, edge {np.mean(kind[keep] == 1):.0%}, "
          f"foliage {np.mean(kind[keep] == 2):.0%}")
    return out[keep], c[keep], kind[keep], normal[keep], strength[keep].astype(np.float32), keep


def semantic(p, normal, kind, sid, scanners, floor_rel=FLOOR_REL):
    """Semantic class per point (see the module docstring)."""
    eye = scanners[sid]
    n = normal * np.sign(np.einsum("ij,ij->i", normal, eye - p) + 1e-9)[:, None]
    rel = p[:, 1] - eye[:, 1]
    leaf = kind == 2
    up, down = n[:, 1] > UP_DOT, n[:, 1] < -UP_DOT
    floor = up & (rel < floor_rel + FLOOR_TOL) & ~leaf
    ceil = down & (rel > CEIL_MIN) & ~leaf
    # Walls: vertical surfaces whose plan cell spans more than WALL_SPAN in height
    # (cabinets and table sides stay objects).
    vert = (np.abs(n[:, 1]) < WALL_DOT) & ~leaf
    ij = np.floor(p[vert][:, [0, 2]] / WALL_CELL).astype(np.int64)
    _, inv = np.unique(ij, axis=0, return_inverse=True)
    inv = inv.ravel()
    y = p[vert, 1]
    m = inv.max(initial=-1) + 1
    lo = np.full(m, np.inf)
    hi = np.full(m, -np.inf)
    np.minimum.at(lo, inv, y)
    np.maximum.at(hi, inv, y)
    wall = np.zeros(len(p), bool)
    wall[np.flatnonzero(vert)] = (hi - lo)[inv] > WALL_SPAN
    sem = np.full(len(p), 3, np.uint8)
    sem[wall] = 1
    sem[floor] = 0
    sem[ceil] = 2
    sem[leaf] = 4
    print("semantic: " + ", ".join(f"{k} {np.mean(sem == i):.0%}" for i, k in enumerate(SEM)))
    return sem


def manhattan_yaw(normal):
    """Rotation (radians, about +Y) of the building's main wall directions."""
    h = normal[np.abs(normal[:, 1]) < 0.3]
    theta = np.arctan2(h[:, 2], h[:, 0])
    w = np.hypot(h[:, 0], h[:, 2])
    # Walls repeat every 90 degrees: average the angle on a 4x circle.
    return float(np.angle(np.sum(w * np.exp(4j * theta))) / 4)


def rot_y(p, a):
    ca, sa = np.cos(a), np.sin(a)
    return np.c_[p[:, 0] * ca - p[:, 2] * sa, p[:, 1], p[:, 0] * sa + p[:, 2] * ca]


def group_mean(inv, m, *arrays):
    cnt = np.bincount(inv, minlength=m)
    out = [np.stack([np.bincount(inv, weights=a[:, k], minlength=m) / cnt
                     for k in range(a.shape[1])], 1) for a in arrays]
    return cnt, out


def grid(pa, c, axis, pitch):
    """Resample points of planes facing `axis` (wall-aligned frame) onto a square
    grid. Within each grid column, points split into separate layers where their
    depth along the axis jumps (parallel planes); one dot per layer."""
    b, d = [k for k in range(3) if k != axis]
    tb = np.floor(pa[:, b] / pitch).astype(np.int64)
    td = np.floor(pa[:, d] / pitch).astype(np.int64)
    depth = pa[:, axis]
    o = np.lexsort((depth, td, tb))
    tb, td, depth, cs = tb[o], td[o], depth[o], c[o]
    brk = np.r_[True, (tb[1:] != tb[:-1]) | (td[1:] != td[:-1]) | (np.diff(depth) > pitch)]
    inv = np.cumsum(brk) - 1
    m = int(inv[-1]) + 1
    cnt, (dep, col) = group_mean(inv, m, depth[:, None], cs.astype(np.float64))
    first = np.flatnonzero(brk)
    q = np.empty((m, 3))
    q[:, b] = (tb[first] + 0.5) * pitch
    q[:, d] = (td[first] + 0.5) * pitch
    q[:, axis] = dep[:, 0]
    keep = cnt >= 2  # a single stray sample is not a surface
    return q[keep], col[keep]


def voxel(p, c, size, mode, seed=7):
    """One point per voxel: the average ("mean") or a random member ("random")."""
    key = np.floor(p / size).astype(np.int64) + (1 << 20)
    key = ((key[:, 0] << 21) | key[:, 1]) << 21 | key[:, 2]
    order = np.random.default_rng(seed).permutation(len(p))
    _, first, inv = np.unique(key[order], return_index=True, return_inverse=True)
    inv = inv.ravel()
    m = len(first)
    _, (pos, col) = group_mean(inv, m, p[order], c[order].astype(np.float64))
    if mode == "random":
        pos = p[order[first]]
    return pos, col


def downsample(p, c, kind, normal, sem, edge, yaw, sizes):
    """Returns points, colours, class byte (semantic | sampling class << 3 |
    grid axis + 1 << 5) and edge strength (0..255). Each semantic and sampling class is sampled on
    its own so cells never mix classes."""
    flat_pitch, edge_size, leaf_size = sizes
    pa = rot_y(p, -yaw)                    # wall-aligned frame
    na = np.abs(rot_y(normal, -yaw))
    axis = np.argmax(na, 1)
    aligned = (kind == 0) & (na.max(1) > AXIS_DOT)
    # Edge strength travels with the colour channels and is averaged per cell.
    ce = np.c_[c.astype(np.float64), edge * 255.0]
    ps, cs, ks = [], [], []
    for s in range(len(SEM)):
        for a in range(3):
            sel = aligned & (axis == a) & (sem == s)
            if not sel.any():
                continue
            q, col = grid(pa[sel], ce[sel], a, flat_pitch)
            ps.append(rot_y(q, yaw))
            cs.append(col)
            ks.append(np.full(len(q), s | (a + 1) << 5, np.uint8))
    n_grid = sum(len(x) for x in ps)
    for s in range(len(SEM)):
        for sk, sel, size, mode in ((0, ~aligned & (kind == 0), flat_pitch, "mean"),
                                    (1, kind == 1, edge_size, "mean"),
                                    (2, kind == 2, leaf_size, "random")):
            sel = sel & (sem == s)
            if not sel.any():
                continue
            q, col = voxel(p[sel], ce[sel], size, mode)
            ps.append(q)
            cs.append(col)
            ks.append(np.full(len(q), s | sk << 3, np.uint8))
    p, ce, k = np.vstack(ps), np.round(np.vstack(cs)), np.concatenate(ks)
    c, e = ce[:, :3].astype(np.uint8), np.clip(ce[:, 3], 0, 255).astype(np.uint8)
    print(f"  grid {n_grid:,}  other {len(p) - n_grid:,}  "
          + "  ".join(f"{name} {np.sum(k & 7 == i):,}" for i, name in enumerate(SEM)))
    return p, c, k, e


class Region:
    """Cells (0.25 m) that belong to the main body of the scene, worked out from
    one sampling and then applied to every output so they all match."""

    def __init__(self, p):
        self.lo = p.min(0) - 1.0
        # 2D footprint: dense columns, closed and hole-filled; keep the largest
        # piece plus a one-cell margin.
        ij = self._cells(p[:, [0, 2]], self.lo[[0, 2]], FOOT_CELL)
        col = np.zeros(ij.max(0) + 2)
        np.add.at(col, tuple(ij.T), 1)
        m = ndimage.binary_fill_holes(ndimage.binary_closing(col >= FOOT_MIN, np.ones((3, 3)), iterations=2))
        lab, _ = ndimage.label(m)
        size = np.bincount(lab.ravel())
        size[0] = 0
        self.foot = ndimage.binary_dilation(lab == np.argmax(size), np.ones((3, 3)))
        # 3D: sparse neighbourhoods.
        idx = self._cells(p, self.lo, DENSE_CELL)
        occ = np.zeros(idx.max(0) + 2, np.float32)
        np.add.at(occ, tuple(idx.T), 1)
        dense = ndimage.uniform_filter(occ, 5, mode="constant") * 125 >= DENSE_MIN
        cells = (occ > 0) & dense & self._foot_3d(occ.shape)
        # 3D: pieces not connected to the main body.
        lab, _ = ndimage.label(cells, structure=np.ones((3, 3, 3)))
        size = np.bincount(lab.ravel(), weights=occ.ravel())
        size[0] = 0
        self.cells = (size >= PIECE_MIN)[lab] & cells

    @staticmethod
    def _cells(q, lo, size):
        return np.floor((q - lo) / size).astype(np.int64)

    def _foot_3d(self, shape):
        # Footprint column for every 3D cell centre.
        x = (np.arange(shape[0]) + 0.5) * DENSE_CELL
        z = (np.arange(shape[2]) + 0.5) * DENSE_CELL
        fx = np.minimum((x / FOOT_CELL).astype(int), self.foot.shape[0] - 1)
        fz = np.minimum((z / FOOT_CELL).astype(int), self.foot.shape[1] - 1)
        return self.foot[np.ix_(fx, fz)][:, None, :]

    def keep(self, p):
        idx = self._cells(p, self.lo, DENSE_CELL)
        inside = np.all((idx >= 0) & (idx < self.cells.shape), 1)
        out = np.zeros(len(p), bool)
        out[inside] = self.cells[tuple(idx[inside].T)]
        return out


class Storeys:
    """Split height per plan cell: just below the upper floor found in that
    cell, or in the nearest cell that has one. Worked out once (desktop
    sampling) and applied to every output."""

    def __init__(self, p, sem, upper_min=UPPER_MIN):
        self.lo = p[:, [0, 2]].min(0) - 1.0
        ij = self._cells(p)
        self.shape = tuple(ij.max(0) + 2)
        up = (sem == 0) & (p[:, 1] > upper_min)
        key = np.ravel_multi_index(tuple(ij[up].T), self.shape)
        y = p[up, 1]
        o = np.lexsort((y, key))
        key, y = key[o], y[o]
        starts = np.r_[0, np.flatnonzero(np.diff(key)) + 1]
        counts = np.diff(np.r_[starts, len(key)])
        ok = counts >= 5
        # 20th percentile of each cell's upper floor points (robust to clutter).
        h = np.full(self.shape, np.nan)
        h.ravel()[key[starts[ok]]] = y[starts[ok] + (counts[ok] * 0.2).astype(int)]
        empty = np.isnan(h)
        if empty.all():
            raise ValueError("No reliable upper-floor cells")
        idx = ndimage.distance_transform_edt(empty, return_distances=False, return_indices=True)
        self.split = h[tuple(idx)] - STOREY_GAP
        print(f"storeys: upper floor found in {np.sum(~empty):,} cells, "
              f"split {np.nanmin(h) - STOREY_GAP:.2f}..{np.nanmax(h) - STOREY_GAP:.2f} m")

    def _cells(self, p):
        return np.floor((p[:, [0, 2]] - self.lo) / STOREY_CELL).astype(np.int64)

    def upper(self, p):
        ij = np.clip(self._cells(p), 0, np.array(self.shape) - 1)
        return p[:, 1] >= self.split[ij[:, 0], ij[:, 1]]


def trace_walls(p, normal, sem, yaw, region, storeys):
    """Wall faces as segments [storey, x0, z0, x1, z1, y0, y1] (three.js coords)."""
    w = (sem == 1) & region.keep(p)
    pa = rot_y(p[w], -yaw)
    na = np.abs(rot_y(normal[w], -yaw))
    top = storeys.upper(p[w])
    out = []
    for s in np.unique(top.astype(int)).tolist():
        for a, b in ((0, 2), (2, 0)):          # plane normal axis, axis along the wall
            q = pa[(top == s) & (na[:, a] > WALL_AXIS)]
            if len(q) < 1000:
                continue
            u, v, y = q[:, a], q[:, b], q[:, 1]
            # Plane offsets: peaks of the smoothed histogram, at least 4 cm apart.
            lo = u.min()
            h = ndimage.gaussian_filter1d(np.bincount(((u - lo) / WALL_BIN).astype(int)).astype(float), 1.5)
            peaks = np.flatnonzero((h == ndimage.maximum_filter1d(h, 9)) & (h > WALL_PEAK))
            if not len(peaks):
                continue
            cen = lo + (peaks + 0.5) * WALL_BIN
            i = np.searchsorted(cen, u).clip(1, max(1, len(cen) - 1))
            near = np.where(np.abs(u - cen[i - 1]) <= np.abs(u - cen[np.minimum(i, len(cen) - 1)]), i - 1,
                            np.minimum(i, len(cen) - 1))
            ok = np.abs(u - cen[near]) < WALL_BAND
            for k in range(len(cen)):
                m = ok & (near == k)
                if m.sum() < 200:
                    continue
                vv, yy, uu = v[m], y[m], u[m]
                v0 = vv.min()
                ci = ((vv - v0) / WALL_RUN_CELL).astype(int)
                n = ci.max() + 1
                cnt = np.bincount(ci, minlength=n)
                ymin, ymax = np.full(n, np.inf), np.full(n, -np.inf)
                np.minimum.at(ymin, ci, yy)
                np.maximum.at(ymax, ci, yy)
                occ = (cnt >= WALL_RUN_MIN) & (ymax - ymin >= WALL_RUN_SPAN)
                occ = ndimage.binary_closing(np.r_[False, occ, False],
                                             np.ones(int(WALL_RUN_GAP / WALL_RUN_CELL) + 1))[1:-1]
                lab, nl = ndimage.label(occ)
                for r in range(1, nl + 1):
                    cells = np.flatnonzero(lab == r)
                    if (cells[-1] - cells[0] + 1) * WALL_RUN_CELL < WALL_LEN_MIN:
                        continue
                    pm = (ci >= cells[0]) & (ci <= cells[-1])
                    c0 = float(np.median(uu[pm]))
                    e = (v0 + cells[0] * WALL_RUN_CELL, v0 + (cells[-1] + 1) * WALL_RUN_CELL)
                    ends = np.zeros((2, 3))
                    ends[:, a], ends[:, b] = c0, e
                    ends = rot_y(ends, yaw)
                    out.append([s, *ends[0, [0, 2]], *ends[1, [0, 2]],
                                float(np.percentile(yy[pm], 1)), float(np.percentile(yy[pm], 99))])
    for s in np.unique(top.astype(int)).tolist():
        L = [np.hypot(g[3] - g[1], g[4] - g[2]) for g in out if g[0] == s]
        print(f"walls {s + 1}F: {len(L)} faces, {sum(L):.0f} m")
    return [[g[0]] + [round(x, 3) for x in g[1:]] for g in out]


def morton_order(q):
    v = (q >> 6).astype(np.uint64)  # 10 bits per axis is enough for locality

    def spread(x):
        x = (x | (x << np.uint64(16))) & np.uint64(0x030000FF)
        x = (x | (x << np.uint64(8))) & np.uint64(0x0300F00F)
        x = (x | (x << np.uint64(4))) & np.uint64(0x030C30C3)
        x = (x | (x << np.uint64(2))) & np.uint64(0x09249249)
        return x

    code = spread(v[:, 0]) | (spread(v[:, 1]) << np.uint64(1)) | (spread(v[:, 2]) << np.uint64(2))
    return np.argsort(code, kind="stable")


def pack(p, c, kind, edge):
    lo, hi = p.min(0).astype(np.float32), p.max(0).astype(np.float32)
    q = np.round((p - lo) / np.where(hi > lo, hi - lo, 1) * 65535).clip(0, 65535).astype(np.uint16)
    o = morton_order(q)
    q, c, kind, edge = q[o], c[o], kind[o], edge[o]
    parts = [b"PCB3", struct.pack("<I", len(q)), struct.pack("<6f", *lo, *hi)]
    for a in range(3):
        parts += [(q[:, a] >> 8).astype(np.uint8).tobytes(), (q[:, a] & 255).astype(np.uint8).tobytes()]
    parts += [np.ascontiguousarray(c[:, a]).tobytes() for a in range(3)]
    parts.append(kind.tobytes())
    # 16 levels are plenty for a brightness lift and compress much better.
    parts.append(((edge.astype(np.uint16) + 8) // 17 * 17).astype(np.uint8).tobytes())
    return b"".join(parts), o, lo, hi


def write(path, p, c, kind, edge):
    data, _, lo, hi = pack(p, c, kind, edge)
    path.write_bytes(gzip.compress(data, compresslevel=9, mtime=0))
    print(f"{path.name}: {len(p):,} points, {path.stat().st_size / 1e6:.1f} MB")
    return lo.tolist(), hi.tolist()


def main():
    src, out = Path(sys.argv[1]), Path(sys.argv[2])
    out.mkdir(parents=True, exist_ok=True)
    cache = out / ".refined.npz"   # KEEP_CACHE=1 reuses the slow refine step
    if os.environ.get("KEEP_CACHE") and cache.exists() and "sem" in np.load(cache).files:
        z = np.load(cache)
        p, c, kind, normal, sem, edge = (z[k] for k in ("p", "c", "kind", "normal", "sem", "edge"))
    else:
        p, c, sid, scanners = load(src)
        p, c, sid = clean(p, c, sid)
        p, c, kind, normal, edge, keep = refine(to_three(p), c)
        sem = semantic(p, normal, kind, sid[keep], to_three(scanners))
        if os.environ.get("KEEP_CACHE"):
            np.savez(cache, p=p, c=c, kind=kind, normal=normal, sem=sem, edge=edge)
    yaw = manhattan_yaw(normal[kind == 0])
    print(f"wall directions: {np.degrees(yaw):.2f} deg")
    info = {}
    region = None
    storeys = None
    for name, sizes in VOXELS.items():   # desktop first: it defines the region
        vp, vc, vk, ve = downsample(p, c, kind, normal, sem, edge, yaw, sizes)
        region = region or Region(vp)
        m = region.keep(vp)
        print(f"  fringe removed: {np.sum(~m):,} points")
        vp, vc, vk, ve = vp[m], vc[m], vk[m], ve[m]
        storeys = storeys or Storeys(vp, vk & 7)
        top = storeys.upper(vp)
        vk = vk | (top.astype(np.uint8) << 7)
        print(f"  2F: {np.mean(top):.0%}")
        lo, hi = write(out / name, vp, vc, vk, ve)
        info[name] = {"points": len(vp), "spacing": dict(zip(("flat", "edge", "foliage"), sizes)),
                      "min": lo, "max": hi}
    (out / "cloud.json").write_text(json.dumps(info, indent=1))
    segs = trace_walls(p, normal, sem, yaw, region, storeys)
    (out / "walls.json").write_text(json.dumps({
        "format": "segments: [storey (0 = 1F, 1 = 2F), x0, z0, x1, z1, y0, y1], metres, three.js axes",
        "segments": segs}, separators=(",", ":")))


if __name__ == "__main__":
    main()
