"""Run with Python 3.11+, NumPy, SciPy, pye57 and Pillow outside the JS-only checks."""
import base64
import gzip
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

        preview = cloud['courtyard']
        self.assertEqual(preview['neutral'], 200)
        self.assertEqual(preview['projected'], 0)
        self.assertEqual(len(preview['places']), 2)
        self.assertFalse(any('photo' in r for r in preview['places']))
        self.assertAlmostEqual(preview['places'][1]['hotspot'][0]-preview['places'][0]['hotspot'][0], 20)

    def test_registered_rgb_and_storeys_follow_sorted_coordinates(self):
        source = self.root / 'rgb.e57'
        with pye57.E57(str(source), mode='w') as scan:
            red = np.array([73, 22, 182], dtype=np.uint8)
            scan.write_scan_raw(dict(cartesianX=np.array([3., 1., 2.]), cartesianY=np.array([1., 2., 3.]),
                                cartesianZ=np.array([4., 0., 0.]), colorRed=red, colorGreen=red, colorBlue=red))
        regions = self.root / 'regions.json'
        regions.write_text(json.dumps([dict(floor='G', min=[0,0,-1], max=[4,4,2]),
                                       dict(floor='L2', min=[0,0,2], max=[4,4,5])]))
        output = self.root / 'preview.json'
        subprocess.run([sys.executable, '-B', SCRIPT.with_name('convert-e57.py'), source, output, '--regions', regions], check=True)
        data = json.loads(output.read_text())['courtyard']
        pcb = gzip.decompress(base64.b64decode(data['cloud']))
        self.assertEqual(struct.unpack_from('<4sI', pcb), (b'PCB3', 3))
        x_sorted = np.argsort(list(pcb[32:35]))
        self.assertEqual(np.array(list(pcb[32+6*3:32+7*3]))[x_sorted].tolist(), [22, 182, 73])
        self.assertEqual(np.array(list(base64.b64decode(data['levels'])))[x_sorted].tolist(), [1, 1, 2])
        self.assertEqual(data['neutral'] + data['projected'], 0)

    def test_per_point_classification_before_desktop_and_mobile_sampling(self):
        source = self.root / 'room.e57'
        a, b = np.meshgrid(np.linspace(-1, 1, 141), np.linspace(-1, 1, 141))
        a, b = a.ravel(), b.ravel()
        xyz = np.vstack([np.c_[a, b, a*0-1.2], np.c_[a, b, a*0+1.2],
                         np.c_[a*0-1, b, a*1.2], np.c_[a, b, a*0-0.2]])
        with pye57.E57(str(source), mode='w') as scan:
            scan.write_scan_raw(dict(zip(['cartesianX', 'cartesianY', 'cartesianZ'], xyz.T)))
        out = self.root/'room.json'
        subprocess.run([sys.executable, '-B', SCRIPT.with_name('convert-e57.py'), source, out], check=True)
        data = json.loads(out.read_text())['courtyard']
        self.assertEqual(data['processed'], len(xyz))
        self.assertGreater(data['classified'], data['count'])
        self.assertGreater(data['count'], data['mobile']['count'])
        for sample in (data, data['mobile']):
            pcb = gzip.decompress(base64.b64decode(sample['cloud']))
            flags, edges = np.frombuffer(pcb[32:], dtype='u1').reshape(11, -1)[9:]
            self.assertEqual(sample['count'], len(flags))
            self.assertTrue({0, 1, 2, 3}.issubset(set(flags & 7)))
            self.assertTrue((flags & 96).any())
            self.assertTrue((flags & 8).any())
            self.assertGreater(edges.max(), 0)
            self.assertEqual(sum(sample['classes'].values()), sample['count'])

    def test_surface_support_and_inferred_floor_cells(self):
        sys.path.insert(0, str(SCRIPT.parent))
        self.addCleanup(sys.path.pop, 0)
        from courtyard import reconcile_surfaces, Floors
        a, b = np.meshgrid(np.linspace(0, 1, 55), np.linspace(0, 1, 55))
        plane = np.c_[a.ravel(), a.ravel()*0, b.ravel()]
        p = np.vstack((plane, plane+[0, 3, 0], [[7, 3, 8]]))
        sem = np.zeros(len(p), dtype='u1')
        sem[1::2] = 3
        sem[-1] = 3
        reconcile_surfaces(p, sem, np.ones(len(p)), np.zeros_like(p), np.ones(len(p)))
        self.assertEqual(sem[1], 0)
        self.assertEqual(sem[-1], 3)
        floors = Floors([], np.zeros(3))
        eyes = np.array([[0., 1.2, 0.], [0., 4.2, 0.]])
        floors.infer(p, sem, eyes)
        self.assertEqual(floors.upper(eyes).tolist(), [1, 2])

    def test_panorama_colours_follow_camera_rotation_wrap_and_poles(self):
        sys.path.insert(0, str(SCRIPT.parent))
        self.addCleanup(sys.path.pop, 0)
        from courtyard import project_rgb, camera
        from types import SimpleNamespace
        image = Image.fromarray(np.arange(32, dtype='u1').reshape(4, 8))
        pose = SimpleNamespace(rotation_matrix=np.array([[0.,0.,1.],[1.,0.,0.],[0.,-1.,0.]]), translation=np.array([3.,1.,2.]))
        world = np.array([[4.,1.,2.],[3.,2.,2.],[2.,1.,2.],[3.,0.,2.],[3.,1.,3.],[3.,1.,1.]])
        rays, heading = camera(SimpleNamespace(isDefined=lambda _: False), pose, world)
        self.assertTrue(heading['estimated'])
        self.assertEqual(project_rgb(image, rays)[:,0].tolist(), [20, 22, 16, 18, 4, 28])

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
