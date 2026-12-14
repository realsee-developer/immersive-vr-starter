"""Read local E57 scans. Optional regions are a JSON list of {floor,room,min:[x,y,z],max:[x,y,z]} in world metres."""
import argparse
import json
import math
from pathlib import Path

import numpy as np
import pye57


def convert(source, target, regions=None):
    scan = pye57.E57(str(source))
    regions = regions or []
    count = sum(scan.get_header(i).point_count for i in range(scan.scan_count))
    stride = max(1, math.ceil(count / 60000))
    samples = []
    for i in range(scan.scan_count):
        # pye57 applies the stored scanner pose here. Do not transform it twice.
        data = scan.read_scan(i, colors=True, transform=True, ignore_missing_fields=True)
        xyz = np.column_stack([data['cartesian' + axis][::stride] for axis in 'XYZ'])
        rgb = np.column_stack([data['color' + channel][::stride] for channel in ('Red','Green','Blue')]) if 'colorRed' in data else None
        for n, point in enumerate(xyz):
            if not np.isfinite(point).all():
                continue
            region = next((item for item in regions if all(lo <= v <= hi for lo,v,hi in zip(item['min'],point,item['max'],strict=True))), {})
            color = '#%02x%02x%02x' % tuple(np.clip(rgb[n],0,255).astype(int)) if rgb is not None else '#81d9f1'
            samples.append([*point, color, str(region.get('floor','')), str(region.get('room',''))])
    if not samples:
        raise ValueError('No finite scan points')
    bounds = np.array([row[:3] for row in samples])
    center = (bounds.min(axis=0) + bounds.max(axis=0)) / 2
    points = [[round(x-center[0],5), round(z-center[2],5), round(center[1]-y,5), color, floor, room]
              for x,y,z,color,floor,room in samples]
    with target.open('x', encoding='utf8') as f:
        json.dump(dict(points=points, center=center.tolist(), stride=stride, sourcePoints=count,
                       scans=scan.scan_count, axes='X,Z,-Y', units='m'), f, separators=(',',':'))
    print(f'Converted {scan.scan_count} scans, showing {len(points)} of {count} source points.')


if __name__ == '__main__':
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('source', type=Path)
    parser.add_argument('output', type=Path)
    parser.add_argument('--regions', type=Path)
    args = parser.parse_args()
    convert(args.source, args.output, json.loads(args.regions.read_text()) if args.regions else None)
