"""Prepare a private Courtyard JSON. Optional --regions bounds are in the E57 world frame (metres)."""
import argparse
import json
import math
import os
from pathlib import Path

import numpy as np
import pye57

from courtyard import make_preview, panorama_index, station


def convert(source, target, regions=None):
    regions = regions or []
    if not isinstance(regions, list) or any(not isinstance(r, dict) or
            any(np.shape(r.get(k)) != (3,) or not np.isfinite(r[k]).all() for k in ('min', 'max')) or
            np.any(np.asarray(r['min']) > r['max']) for r in regions):
        raise ValueError('Expected regions with ordered, finite XYZ bounds in metres.')
    if len(set(str(r['floor']) for r in regions if r.get('floor') is not None)) > 255:
        raise ValueError('At most 255 floor identifiers are supported.')
    scan = pye57.E57(str(source))
    count = sum(scan.get_header(i).point_count for i in range(scan.scan_count))
    scan_ids = []
    samples, colors, stations = [], [], []
    projected, neutral = 0, 0
    images = panorama_index(scan)
    for i in range(scan.scan_count):
        # Apply each scan pose exactly once, before centring or applying region bounds.
        data = scan.read_scan(i, colors=True, transform=True, ignore_missing_fields=True)
        xyz = np.column_stack([data['cartesian' + axis] for axis in 'XYZ'])
        ok = np.isfinite(xyz).all(axis=1)
        if not ok.any():
            continue
        samples.append(xyz[ok])
        scan_ids.append(np.full(len(samples[-1]), i, dtype=np.int32))
        rgb = None
        if all('color'+k in data for k in ('Red', 'Green', 'Blue')):
            rgb = np.column_stack([data['color' + k] for k in ('Red', 'Green', 'Blue')])[ok]
        place, projected_rgb = station(scan.get_header(i), i, images, regions, samples[-1], rgb is None)
        if rgb is None:
            if projected_rgb is not None:
                projected += len(projected_rgb)
                rgb = projected_rgb
            else:
                neutral += len(samples[-1])
                rgb = np.full(samples[-1].shape, 168, dtype='u1')
        colors.append(rgb)
        if place:
            stations.append(place)
    if not samples:
        raise ValueError('No finite scan points')
    xyz = np.concatenate(samples)
    lo, hi = xyz.min(axis=0), xyz.max(axis=0)
    center = (lo + hi) / 2
    rgb = np.concatenate(colors).clip(0, 255).astype('u1')
    del samples, colors
    preview = make_preview(xyz, rgb, center, stations, regions, np.concatenate(scan_ids))
    preview.update(projected=projected, neutral=neutral)
    print(f'Source colours: {len(xyz)-projected-neutral} native RGB, {projected} panorama, {neutral} neutral.')
    # Keep the compact world-space sample and its established JSON contract for older clients.
    stride = max(1, math.ceil(len(xyz)/60000))
    points = []
    for point, color in zip(xyz[::stride], rgb[::stride]):
        r = next((r for r in regions if np.all(point >= r['min']) and np.all(point <= r['max'])), {})
        x, y, z = point - center
        points.append([round(x,5), round(z,5), round(-y,5), '#%02x%02x%02x' % tuple(color),
                       str(r.get('floor','')), str(r.get('room',''))])
    with target.open('x', encoding='utf8') as f:
        json.dump(dict(points=points, center=center.tolist(), stride=stride, sourcePoints=count,
                       scans=scan.scan_count, axes='X,Z,-Y', units='m', courtyard=preview),
                  f, separators=(',',':'), allow_nan=False)
    print(f'Converted {scan.scan_count} scans, showing {preview["count"]} of {count} source points. '
          f'{len(stations)} stations, {sum("photo" in s for s in stations)} panoramas, {len(preview["walls"])} wall runs.')


if __name__ == '__main__':
    os.umask(0o077)
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('source', type=Path)
    parser.add_argument('output', type=Path)
    parser.add_argument('--regions', type=Path)
    args = parser.parse_args()
    convert(args.source, args.output, json.loads(args.regions.read_text()) if args.regions else None)
