"""Run with Python 3.11+, NumPy, pye57 and Pillow outside the JS-only checks."""
import io
import json
from pathlib import Path
import struct
import subprocess
import sys
import tempfile
import unittest
import zipfile

import numpy as np
from PIL import Image
import pye57

SCRIPT = Path(__file__).resolve().parents[1] / 'scripts' / 'build-export.py'


class ExportBuildTest(unittest.TestCase):
    def setUp(self):
        tmp = tempfile.TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        self.root = Path(tmp.name)
        self.out = self.root / 'preview'

    def build(self, kind, indexes=None):
        (self.root / 'task.json').write_text(json.dumps(dict(artifact=kind, indexes=indexes)))
        return subprocess.run([sys.executable, '-B', SCRIPT, self.root], capture_output=True, check=True)

    def test_nested_glb_textures_and_scanner_axes(self):
        doc = dict(asset=dict(version='2.0', generator='Open Asset Import Library (assimp v5.2.0)'),
                   buffers=[dict(byteLength=4)], bufferViews=[], images=[dict(uri='texture_0.jpg')],
                   scenes=[dict(nodes=[0])], nodes=[dict(mesh=0)])
        header = json.dumps(doc).encode()
        header += b' ' * (-len(header) % 4)
        glb = (struct.pack('<4sIII4s', b'glTF', 2, 32+len(header), len(header), b'JSON') + header
               + struct.pack('<I4s', 4, b'BIN\0') + b'abcd')
        inner = io.BytesIO()
        with zipfile.ZipFile(inner, 'w') as z:
            z.writestr('output_00.glb', glb)
            z.writestr('texture_0.jpg', b'jpeg-fixture')
        with zipfile.ZipFile(self.root / 'artifact.zip', 'w') as z:
            z.writestr('Basic_Model.zip', inner.getvalue())
        self.build('model')
        data = (self.out / 'model.glb').read_bytes()
        header_size = struct.unpack_from('<I', data, 12)[0]
        model = json.loads(data[20:20+header_size])
        self.assertEqual(model['images'], [{'mimeType': 'image/jpeg', 'bufferView': 0}])
        self.assertEqual(model['bufferViews'][0]['byteOffset'], 4)
        self.assertEqual(model['nodes'][1]['children'], [0])
        self.assertAlmostEqual(model['nodes'][1]['rotation'][0], -0.70710678)
        self.assertIn(b'jpeg-fixture', data)

    def test_transforms_scans_once(self):
        source = self.root / 'test.e57'
        with pye57.E57(str(source), mode='w') as scan:
            for i in range(2):
                d = np.arange(100, dtype=np.float64) / 10
                scan.write_scan_raw({'cartesianX': d, 'cartesianY': d+2, 'cartesianZ': d/3},
                                    translation=np.array([20*i, 0., 0.]))
        with zipfile.ZipFile(self.root / 'artifact.zip', 'w') as z:
            z.write(source, 'nested/site.e57')
        self.build('point_cloud')
        cloud = json.loads((self.out/'cloud.json').read_text())
        self.assertEqual(cloud['scans'], 2)
        self.assertEqual(len(cloud['points']), 200)
        self.assertAlmostEqual(cloud['points'][100][0]-cloud['points'][0][0], 20)

    def test_full_panorama_inventory_and_missing_point(self):
        with zipfile.ZipFile(self.root / 'artifact.zip', 'w') as z:
            for index in [0, 4]:
                for n, side in enumerate(('front','back','up','down','left','right')):
                    data = io.BytesIO()
                    Image.new('RGB', (64, 64), (40*n,120,index*50)).save(data, format='JPEG')
                    z.writestr(f'pano_{index}/cube_64/{side}.jpg', data.getvalue())
        with self.assertRaises(subprocess.CalledProcessError):
            self.build('panorama', [0, 3, 4])
        self.assertFalse(self.out.exists())
        self.build('panorama', [0, 4])
        with Image.open(self.out/'pano_0.jpg') as image:
            self.assertEqual(image.size, (256, 128))
            self.assertLess(image.getpixel((128, 64))[0], 5)
        self.assertEqual(json.loads((self.out/'index.json').read_text())['indexes'], [0, 4])


if __name__ == '__main__':
    unittest.main()
