"""Process a downloaded archive outside the project. Only write known filenames."""
import json
import struct
from contextlib import ExitStack
import os
import re
import shutil
import subprocess
import sys
import tempfile
from pathlib import Path, PurePosixPath
from zipfile import ZipFile


def unpack(z, entry, path):
    with z.open(entry) as src, path.open('xb') as dst:
        shutil.copyfileobj(src, dst, length=1024 * 1024)


def panoramas(z, entries, out, indexes):
    from PIL import Image
    from cubemap import stitch
    found = {}
    for entry in entries:
        m = re.search(r'(?:^|/)pano_(\d+)/(?:cube_(\d+)/)?([^/]+)\.(?:jpg|jpeg|png)$', entry.filename, re.I)
        if not m:
            continue
        idx, size, face = m.groups()
        found.setdefault(int(idx), {}).setdefault(int(size or 0), {})[face.lower()] = entry
    if not indexes or set(indexes) != set(found):
        raise ValueError('Panorama inventory mismatch. Check the archive and capture indexes.')
    for idx in indexes:
        groups = found[idx]
        target = out / f'pano_{idx}.jpg'
        complete = [s for s, images in groups.items() if set(('left','right','front','back','up','down')) <= images.keys()]
        if complete:
            stitch(z, groups[max(complete)], target)
        elif len(groups.get(0, {})) == 1:
            with z.open(next(iter(groups[0].values()))) as src, Image.open(src) as img:
                if img.width != 2 * img.height:
                    raise ValueError('Expected a 2:1 panorama')
                img.convert('RGB').save(target, quality=96)
        else:
            raise ValueError(f'Incomplete or unknown cube layout at capture {idx}')
    (out/'index.json').write_text(json.dumps(dict(indexes=indexes)))
    print(f'Built all {len(indexes)} panoramas. Verify orientation and seams before editing.')


def embed_model(z, entry, target):
    """Preserve geometry and materials while embedding the download's relative textures."""
    source = z.read(entry)
    magic, version, length, size, chunk = struct.unpack_from('<4sIII4s', source)
    if (magic, version, length, chunk) != (b'glTF', 2, len(source), b'JSON'):
        raise ValueError('Expected a GLB 2.0 model')
    doc = json.loads(source[20:20+size])
    external = [im for im in doc.get('images', []) if 'uri' in im and not im['uri'].startswith('data:')]
    # Realsee's Assimp basic export preserves scanner coordinates (Z up).
    # Convert at the scene roots only. Local uploads already use glTF axes.
    if (doc['asset'].get('generator', '').startswith('Open Asset Import Library (assimp') and
            re.fullmatch(r'output_\d+\.glb', PurePosixPath(entry.filename).name, re.I)):
        for scene in doc['scenes']:
            if not scene.get('nodes') or any(
                key in doc['nodes'][node] for node in scene['nodes'] for key in ('rotation', 'matrix')
            ):
                continue
            doc['nodes'].append(dict(name='Realsee Z-up to glTF Y-up', children=scene['nodes'],
                                     rotation=[-2**-0.5, 0, 0, 2**-0.5]))
            scene['nodes'] = [len(doc['nodes']) - 1]
    n, kind = struct.unpack_from('<I4s', source, 20+size)
    binary = bytearray(source[28+size:])
    if kind != b'BIN\0' or len(binary) != n or len(doc['buffers']) != 1:
        raise ValueError('Expected one embedded geometry buffer')
    for image in external:
        relative = PurePosixPath(image.pop('uri'))
        mime = {'.jpg':'image/jpeg', '.jpeg':'image/jpeg', '.png':'image/png', '.webp':'image/webp'}.get(relative.suffix.lower())
        if relative.is_absolute() or '..' in relative.parts or not mime:
            raise ValueError('Unsupported external texture reference')
        texture = z.read(str(PurePosixPath(entry.filename).parent / relative))
        image.update(bufferView=len(doc['bufferViews']), mimeType=mime)
        doc['bufferViews'].append(dict(buffer=0, byteOffset=len(binary), byteLength=len(texture)))
        binary.extend(texture)
        binary.extend(b'\0' * (-len(binary) % 4))
    doc['buffers'][0]['byteLength'] = len(binary)
    header = json.dumps(doc, separators=(',',':')).encode('utf-8')
    header += b' ' * (-len(header) % 4)
    with target.open('xb') as out:
        out.write(struct.pack('<4sIII4s', b'glTF', 2, 28+len(header)+len(binary), len(header), b'JSON'))
        out.write(header)
        out.write(struct.pack('<I4s', len(binary), b'BIN\0'))
        out.write(binary)
    print(f'Embedded {len(external)} exported textures.')


def build(root):
    info = json.loads((root/'task.json').read_text())
    kind = info['artifact']
    preview = root/'preview'
    if preview.exists():
        raise ValueError('Preview already exists. Keep the existing files.')
    with tempfile.TemporaryDirectory(dir=root) as temp, ExitStack() as stack:
        out = Path(temp) / 'preview'
        out.mkdir()
        archive = root/'artifact.zip'
        for depth in range(3):
            z = stack.enter_context(ZipFile(archive))
            entries = [item for item in z.infolist() if not item.is_dir() and '__MACOSX' not in item.filename]
            if sum(item.file_size for item in entries) > shutil.disk_usage(root).free:
                raise ValueError('Insufficient disk space for this archive')
            if len(entries) != 1 or not entries[0].filename.lower().endswith('.zip'):
                break
            archive = Path(temp) / f'package-{depth}.zip'
            unpack(z, entries[0], archive)
        if kind == 'panorama':
            panoramas(z, entries, out, info['indexes'])
        elif kind in ('model', 'point_cloud'):
            suffix = '.glb' if kind == 'model' else '.e57'
            matches = [item for item in entries if PurePosixPath(item.filename).suffix.lower() == suffix]
            if len(matches) != 1:
                raise ValueError('Expected a single ' + suffix + ' file in the download')
            if kind == 'model':
                embed_model(z, matches[0], out/'model.glb')
            else:
                source = out / 'scan.e57'
                unpack(z, matches[0], source)
                subprocess.run([sys.executable, '-B', Path(__file__).with_name('convert-e57.py'), source, out/'cloud.json'], check=True)
        else:
            raise ValueError('Unknown export type')
        out.rename(preview)


if __name__ == '__main__':
    os.umask(0o077)
    build(Path(sys.argv[1]))
