"""Convert a complete set of named cube faces into one equirectangular panorama."""
import numpy as np
from PIL import Image


def stitch(archive, faces, target):
    # Conventional camera, looking along -Z. Process latitude strips to bound working memory.
    planes = {}
    for key in ('front', 'back', 'left', 'right', 'up', 'down'):
        with archive.open(faces[key]) as raw, Image.open(raw) as image:
            if image.width != image.height or (planes and size != image.width):
                raise ValueError('Cube faces must be square and have identical dimensions')
            size = image.width
            planes[key] = np.asarray(image.convert('RGB'))
    width, height = 4 * size, 2 * size
    pano = Image.new('RGB', (width, height))
    lon = ((np.arange(width) + .5) / width - .5) * (2 * np.pi)
    for start in range(0, height, 64):
        lat = (.5 - (np.arange(start, min(height, start + 64)) + .5) / height)[:, None] * np.pi
        x, y, z = np.broadcast_arrays(np.cos(lat)*np.sin(lon), np.sin(lat), np.cos(lat)*np.cos(lon))
        axis = np.maximum(np.maximum(abs(x), abs(y)), abs(z))
        strip = np.empty((*x.shape, 3), dtype=np.uint8)
        for key, depth, u, v in (('front', z, x, -y), ('back', -z, -x, -y),
                                  ('right', x, -z, -y), ('left', -x, z, -y),
                                  ('up', y, x, z), ('down', -y, x, -z)):
            mask = depth == axis
            def pixels(a):
                return np.clip(((a[mask]/axis[mask]+1) * (size/2)).astype(int), 0, size-1)
            strip[mask] = planes[key][pixels(v), pixels(u)]
        pano.paste(Image.fromarray(strip), (0, start))
    pano.save(target, quality=96)
