"""Build the Courtyard viewer's PCB3 byte planes and station metadata from an arbitrary E57."""
import base64
import gzip
import io
import math
from pathlib import Path
import sys

import numpy as np
from PIL import Image

# The release places the original Courtyard build tool beside this module.
if not Path(__file__).with_name('prepare_cloud.py').exists():
    sys.path.insert(0, str(Path(__file__).resolve().parents[3] / 'showcases/courtyard-point-cloud/tools'))
import prepare_cloud as pipeline


def encode(data):
    return base64.b64encode(data).decode('ascii')


def panorama_index(scan):
    root = scan.image_file.root()
    if not root.isDefined('images2D'):
        return {}
    result = {}
    images = root['images2D']
    for i in range(len(images)):
        image = images[i]
        if image.isDefined('associatedData3DGuid') and image.isDefined('sphericalRepresentation'):
            result[image['associatedData3DGuid'].value()] = image
    return result


def project_rgb(photo, rays):
    """Camera frame: right, down, forward. Wrap the seam and clamp the poles."""
    x, y, z = rays.T
    u = (0.5 + np.arctan2(x, z)/(2*math.pi)) * photo.width
    v = (0.5 + np.arctan2(y, np.hypot(x, z))/math.pi) * photo.height
    return np.asarray(photo.convert('RGB'))[v.astype(int).clip(0, photo.height-1), u.astype(int) % photo.width]


def camera(image, header, xyz):
    if image.isDefined('pose') and image['pose'].isDefined('rotation'):
        pose = image['pose']
        rot = pose['rotation']
        w, x, y, z = (rot[k].value() for k in 'wxyz')
        # Columns of the camera-to-world rotation in the ASTM frame (+X forward, +Z up).
        forward = np.array([1-2*(y*y+z*z), 2*(x*y+w*z), 2*(x*z-w*y)])
        left = np.array([2*(x*y-w*z), 1-2*(x*x+z*z), 2*(y*z+w*x)])
        up = np.array([2*(x*z+w*y), 2*(y*z-w*x), 1-2*(x*x+y*y)])
        origin = [pose['translation'][k].value() for k in 'xyz'] if pose.isDefined('translation') else header.translation
        rays = (xyz - origin) @ np.column_stack([-left, -up, forward])
        return rays, {'a0': math.pi - math.atan2(forward[1], forward[0]), 'dir': 1}
    # Galois embeds unposed 360 images in scanner coordinates (+Y down, +Z forward).
    # Restrict this estimate to upright camera frames and an explicitly linked image.
    rotation = header.rotation_matrix
    if rotation[2, 1] < -0.98:
        rays = (xyz - header.translation) @ rotation
        return rays, {'a0': math.atan2(rotation[1, 2], -rotation[0, 2]), 'dir': 1, 'estimated': True}
    return None, None


def panorama(image, header, xyz, needs_rgb):
    if image is None:
        return {}, None
    sphere = image['sphericalRepresentation']
    for field in ('jpegImage', 'pngImage'):
        if not sphere.isDefined(field):
            continue
        blob = sphere[field]
        if blob.byteCount() > 64 * 1024**2:
            return {}, None
        with Image.open(io.BytesIO(blob.read_buffer().tobytes())) as photo:
            if photo.width != 2 * photo.height or photo.width * photo.height > 90000000:
                return {}, None
            # Reject cropped spherical images whose angular span is known to be incomplete.
            for key, size, span in [('pixelWidth', photo.width, 2*math.pi), ('pixelHeight', photo.height, math.pi)]:
                if sphere.isDefined(key) and abs(sphere[key].value()*size - span) > 0.02:
                    return {}, None
            rays, heading = camera(image, header, xyz)
            rgb = project_rgb(photo, rays) if needs_rgb and rays is not None else None
            def jpeg(size):
                photo.thumbnail(size, Image.Resampling.LANCZOS)
                buf = io.BytesIO()
                photo.convert('RGB').save(buf, 'JPEG', quality=84)
                return encode(buf.getvalue())
            data = {'photo': jpeg((1536, 768)), 'thumb': jpeg((240, 120))}
        if heading:
            data['pano'] = heading
        return data, rgb
    return {}, None


def station(header, index, images, regions, xyz, needs_rgb):
    location = np.asarray(header.translation) if header.has_pose() else None
    if location is None or not np.isfinite(location).all():
        return None, None
    region = next((r for r in regions if np.all(location >= r['min']) and np.all(location <= r['max'])), {})
    name = str(region.get('room', '')).strip()
    record = {'index': index, 'world': location.tolist(), 'name': name, 'floor': str(region.get('floor', ''))}
    try:
        photo, rgb = panorama(images.get(header.guid), header, xyz, needs_rgb)
        record.update(photo)
        return record, rgb
    except (OSError, ValueError, RuntimeError, Image.DecompressionBombError):
        # A malformed optional image must not prevent the scan itself from opening.
        return record, None


def to_view(xyz, center):
    return (xyz[:, [0, 2, 1]] - center[[0, 2, 1]]) * [1, 1, -1]


class Floors:
    """Assign both sampled points and original wall faces in the same coordinate frame."""
    def __init__(self, regions, center):
        self.names = list(dict.fromkeys(str(r['floor']) for r in regions if r.get('floor') is not None))
        self.bounds = []
        self.splits = []
        for r in regions:
            if r.get('floor') is not None:
                ends = to_view(np.asarray([r['min'], r['max']]), center)
                self.bounds.append((ends.min(0), ends.max(0), self.names.index(str(r['floor'])) + 1))

    def infer(self, p, sem, eyes):
        # Split only when both station heights and classified floor returns support it.
        if self.bounds or len(eyes) < 2 or np.prod(np.ptp(p[:, [0, 2]], axis=0)/pipeline.STOREY_CELL+8) > 4000000:
            return
        heights = np.sort(eyes[:, 1])
        groups = np.split(heights, np.flatnonzero(np.diff(heights) >= pipeline.UPPER_MIN)+1)
        if not 2 <= len(groups) <= 255:
            return
        surfaces = []
        for group in groups:
            mask = (sem == 0) & (p[:, 1] < group.max()-0.5) & (p[:, 1] > group.min()-2.5)
            if mask.sum() < 100:
                return
            surfaces.append(float(np.median(p[mask, 1])))
        if min(np.diff(surfaces)) < 2:
            return
        try:
            self.splits = [pipeline.Storeys(p, sem, (lo+hi)/2) for lo, hi in zip(surfaces, surfaces[1:])]
        except ValueError:
            return
        self.names = [f'{i+1}F ≈' for i in range(len(groups))]

    def upper(self, points):
        if self.splits:
            levels = np.ones(len(points), dtype='u1')
            for split in self.splits:
                levels += split.upper(points)
            return levels
        levels = np.zeros(len(points), dtype='u1')
        for lo, hi, level in reversed(self.bounds):
            levels[((points >= lo) & (points <= hi)).all(axis=1)] = level
        return levels


class Footprint:
    def __init__(self, points):
        self.region = None
        # Only apply the original dense footprint mask where its cell grid fits in memory.
        cells = np.ptp(points, axis=0) / pipeline.DENSE_CELL + 8
        if len(points) >= pipeline.PIECE_MIN and np.prod(cells) < 16000000:
            candidate = pipeline.Region(points)
            if candidate.keep(points).mean() > 0.5:
                self.region = candidate

    def keep(self, points):
        if self.region is None:
            return np.ones(len(points), dtype=bool)
        return self.region.keep(points)


def sampled(points, colors, kinds, edges, footprint, floors):
    keep = footprint.keep(points)
    if keep.any() and not keep.all():
        points, colors, kinds, edges = (a[keep] for a in (points, colors, kinds, edges))
    raw, order, _, _ = pipeline.pack(points, colors, kinds, edges)
    levels = floors.upper(points)[order]
    return dict(cloud=encode(gzip.compress(raw, compresslevel=3, mtime=0)), count=len(points),
                levels=encode(levels.tobytes()) if floors.names else '',
                classes=dict(zip(pipeline.SEM, np.bincount(kinds & 7, minlength=5).tolist())),
                edges=int(np.count_nonzero((kinds >> 3) & 1)))


def reconcile_surfaces(p, sem, kind, normals, strength):
    """A few cm of disagreement between overlapping scans makes a flat ceiling look
    like a cloud of edges. Extend well-supported horizontal planes only within
    cells that have their own near-horizontal returns at the same elevation."""
    for label in (0, 2):
        y = p[sem == label, 1]
        if len(y) < 1000:
            continue
        bins, counts = np.unique(np.rint(y / 0.04).astype(int), return_counts=True)
        peaks = []
        for i in np.argsort(-counts):
            if counts[i] < max(500, len(y)*0.035):
                break
            height = bins[i]*0.04
            if any(abs(height-h) < 0.20 for h in peaks):
                continue
            peaks.append(height)
            ids = np.flatnonzero(np.abs(p[:, 1]-height) < 0.10)
            cells = np.floor(p[ids][:, [0,2]]/0.16).astype(np.int64)
            _, index = np.unique(cells, axis=0, return_inverse=True)
            index = index.ravel()
            support = np.bincount(index, weights=(sem[ids] == label))
            supported = (support >= 8) & (support >= np.bincount(index)*0.32)
            plane = ids[supported[index]]
            sem[plane] = label
            # Preserve boundary points at the edges of the plane.
            flat = plane[np.abs(p[plane, 1]-height) < 0.05]
            kind[flat] = 0
            normals[flat] = [0, 1 if label == 0 else -1, 0]
            strength[flat] = 0


def geometry(points, rgb, sid, eyes, floors):
    # The original 16-neighbour PCA runs before any thinning. Never pre-stride a scan.
    if len(points) < pipeline.K:
        empty = np.zeros(len(points), dtype='u1')
        desktop = sampled(points, rgb, empty+3, empty, Footprint(points), floors)
        return desktop, None, [], 0
    p, c, kind, normals, strength, keep = pipeline.refine(points, rgb, chunk=80000)
    sid = sid[keep]
    # Estimate the actual scanner height from the dominant surface below the cameras.
    heights = eyes[sid, 1] - p[:, 1]
    bins = np.rint(heights[(heights > 0.65) & (heights < 2.6)] / 0.04).astype(int)
    floor_rel = -np.bincount(bins).argmax()*0.04 if len(bins) > 100 else pipeline.FLOOR_REL
    sem = pipeline.semantic(p, normals, kind, sid, eyes, floor_rel)
    if np.mean(kind == 1) > 0.5:
        reconcile_surfaces(p, sem, kind, normals, strength)
    yaw = pipeline.manhattan_yaw(normals[kind == 0])
    footprint = None
    outputs = []
    for sizes in pipeline.VOXELS.values():
        vp, vc, vk, ve = pipeline.downsample(p, c, kind, normals, sem, strength, yaw, sizes)
        # Very sparse scans can have no grid cells containing two returns.
        if not len(vp):
            vp, vc, vk, ve = p, c, sem | (kind << 3), np.rint(strength*255).astype('u1')
        if footprint is None:
            footprint = Footprint(vp)
            floors.infer(vp, vk & 7, eyes)
        outputs.append(sampled(vp, vc, vk, ve, footprint, floors))
    walls = pipeline.trace_walls(p, normals, sem, yaw, footprint, floors)
    return outputs[0], outputs[1], walls, len(p)


def make_preview(xyz, rgb, center, stations, regions, sid):
    points = to_view(xyz, center)
    floors = Floors(regions, center)
    eyes = np.tile(np.median(points, axis=0), (int(sid.max())+1, 1))
    for s in stations:
        eyes[s['index']] = to_view(np.array([s['world']]), center)[0]
    desktop, mobile, walls, classified = geometry(points, rgb, sid, eyes, floors)
    places = []
    for s in stations:
        x, y, z = np.asarray(s['world']) - center
        if floors.splits:
            s['floor'] = floors.names[floors.upper(eyes[s['index']:s['index']+1])[0]-1]
        places.append({**{k:v for k,v in s.items() if k != 'world'}, 'hotspot': [float(x), float(z), float(-y)]})
    # Regions without a scanner still have a real selectable focus when they contain points.
    for r in regions:
        name, floor = str(r.get('room', '')).strip(), str(r.get('floor', ''))
        if not name or any(s['name'] == name and s['floor'] == floor for s in places):
            continue
        mask = ((xyz >= r['min']) & (xyz <= r['max'])).all(axis=1)
        if mask.any():
            places.append({'name': name, 'floor': floor, 'hotspot': to_view(xyz[mask].mean(axis=0, keepdims=True), center)[0].tolist()})
    return dict(format='PCB3', **desktop, mobile=mobile, places=places, walls=walls,
                classified=classified, processed=len(points),
                floors=[dict(id=i+1, name=name) for i, name in enumerate(floors.names)])
