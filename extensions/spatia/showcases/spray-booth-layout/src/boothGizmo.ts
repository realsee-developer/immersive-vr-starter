import {
  ConeBufferGeometry, CylinderBufferGeometry, Group, Mesh, MeshBasicMaterial,
  SphereBufferGeometry, TorusBufferGeometry, Vector3, type Camera, type Raycaster,
} from 'three';

export type BoothHandle = 'x' | 'z' | 'rotate';

export function createBoothGizmo(camera: Camera, viewport: HTMLElement) {
  const root = new Group();
  root.name = 'Spray booth transform handles';
  root.visible = false;
  const handles = new Map<Mesh, BoothHandle>();
  const colors = { x: 0xff555c, z: 0x4b9eff, rotate: 0x48dd87 };
  const materials = {
    x: new MeshBasicMaterial({ color: colors.x, depthTest: false, depthWrite: false }),
    z: new MeshBasicMaterial({ color: colors.z, depthTest: false, depthWrite: false }),
    rotate: new MeshBasicMaterial({ color: colors.rotate, depthTest: false, depthWrite: false }),
  };

  function handle(part: Mesh, axis: BoothHandle) {
    part.renderOrder = 1001;
    handles.set(part, axis);
    root.add(part);
    return part;
  }

  for (const axis of ['x', 'z'] as const) {
    const shaft = handle(new Mesh(new CylinderBufferGeometry(.035, .035, .84, 12), materials[axis]), axis);
    const arrow = handle(new Mesh(new ConeBufferGeometry(.115, .27, 16), materials[axis]), axis);
    shaft.position[axis] = .57;
    arrow.position[axis] = 1.09;
    if (axis === 'x') shaft.rotation.z = arrow.rotation.z = -Math.PI / 2;
    else shaft.rotation.x = arrow.rotation.x = Math.PI / 2;
  }

  const ring = handle(new Mesh(new TorusBufferGeometry(.71, .030, 10, 64), materials.rotate), 'rotate');
  ring.rotation.x = -Math.PI / 2;
  for (const sign of [-1, 1]) {
    const grip = handle(new Mesh(new SphereBufferGeometry(.083, 12, 8), materials.rotate), 'rotate');
    grip.position.set(sign * .502, 0, -sign * .502);
  }

  const center = new Vector3();
  const probe = new Vector3();
  const right = new Vector3();
  const meshes = [...handles.keys()];

  return {
    root,
    update(position: Vector3) {
      if (!root.visible) return;
      root.position.copy(position);
      root.position.y += .55;
      center.copy(root.position).project(camera);
      right.setFromMatrixColumn(camera.matrixWorld, 0).normalize();
      probe.copy(root.position).add(right).project(camera);
      const pixelsPerMeter = Math.abs(probe.x - center.x) * viewport.clientWidth / 2;
      if (Number.isFinite(pixelsPerMeter) && pixelsPerMeter > 0) {
        root.scale.setScalar(Math.min(4.5, Math.max(.58, 85 / pixelsPerMeter)));
      }
      root.updateMatrixWorld(true);
    },
    pick(ray: Raycaster) {
      if (!root.visible) return undefined;
      const hit = ray.intersectObjects(meshes, false)[0];
      return hit && handles.get(hit.object as Mesh);
    },
    highlight(axis?: BoothHandle) {
      for (const key of ['x', 'z', 'rotate'] as const) {
        materials[key].color.setHex(key === axis ? 0xffffff : colors[key]);
      }
    },
    dispose() {
      for (const mesh of meshes) mesh.geometry.dispose();
      for (const material of Object.values(materials)) material.dispose();
      root.parent?.remove(root);
    },
  };
}
