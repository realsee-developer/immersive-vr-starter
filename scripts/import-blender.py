"""Import the prepared GLB as a packed reference in a NEW Blender process.

blender --background --factory-startup --python-exit-code 1 --python scripts/import-blender.py -- model.glb reference.blend
Or, in a separate Python process with bpy installed, use python scripts/import-blender.py model.glb reference.blend.
"""
import sys
from pathlib import Path

import bpy

args = sys.argv[sys.argv.index('--') + 1:] if '--' in sys.argv else sys.argv[1:]
source, output = (Path(arg).resolve() for arg in args)
if not source.is_file() or source.suffix.lower() != '.glb' or output.suffix.lower() != '.blend' or output.exists():
    raise ValueError('Choose the prepared GLB and a new .blend path')
if not bpy.app.background:
    raise RuntimeError('Use a new background process to avoid modifying an open project')
bpy.ops.wm.read_factory_settings(use_empty=True)
bpy.ops.import_scene.gltf(filepath=str(source))
scene = bpy.context.scene
reference = bpy.data.collections.new('Scan reference')
scene.collection.children.link(reference)
for obj in list(scene.objects):
    for collection in list(obj.users_collection):
        collection.objects.unlink(obj)
    reference.objects.link(obj)
scene.collection.children.link(bpy.data.collections.new('Reconstruction'))
bpy.ops.file.pack_all()
bpy.ops.wm.save_as_mainfile(filepath=str(output), compress=True)
bpy.ops.wm.open_mainfile(filepath=str(output), load_ui=False)
meshes = [obj for obj in bpy.data.collections['Scan reference'].all_objects if obj.type == 'MESH']
if not meshes or not any(len(obj.data.polygons) for obj in meshes):
    raise RuntimeError('No scan mesh after reopening the file')
print('Reopened scan reference:', len(meshes), 'meshes,', sum(len(obj.data.polygons) for obj in meshes), 'faces,',
      sum(bool(image.packed_file) for image in bpy.data.images), 'packed images.')
