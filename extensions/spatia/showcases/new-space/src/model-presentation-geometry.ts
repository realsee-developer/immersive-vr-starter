import { Box3, BufferAttribute, BufferGeometry, Mesh, Vector3, type Geometry, type Material, type Object3D } from 'three';

export interface PreparedExhibitGeometry {
  bounds: Box3;
  cropped: boolean;
  /** Restore originals before calling the SDK loader's dispose(). */
  dispose(): void;
}

/**
 * A reversible preview treatment for the two byte-identical supplied busts.
 * Source GLBs, materials, UVs, normals and authored transforms stay untouched.
 * A changed asset or unsupported mesh receives no automatic crop.
 */
export function prepareExhibitGeometry(id: string, model: Object3D): PreparedExhibitGeometry {
  model.updateMatrixWorld(true);
  const originalBounds = new Box3().setFromObject(model);
  const unchanged = (): PreparedExhibitGeometry => ({ bounds: originalBounds, cropped: false, dispose() {} });
  if (id !== 'artwork-1' && id !== 'artwork-2') return unchanged();
  const meshes: Mesh[] = [];
  model.traverse(object => { if (object instanceof Mesh) meshes.push(object as Mesh<Geometry | BufferGeometry, Material | Material[]>); });
  const mesh = meshes[0];
  if (meshes.length !== 1 || !mesh || !(mesh.geometry instanceof BufferGeometry)
    || (mesh as Mesh & { isSkinnedMesh?: boolean }).isSkinnedMesh) return unchanged();
  const source = mesh.geometry;
  const position = source.getAttribute('position');
  const index = source.index;
  const size = originalBounds.getSize(new Vector3());
  // These measured bounds/counts identify the analysed, static scan profile;
  // do not apply a destructive assumption to a replacement customer asset.
  if (!position || !index || position.count !== 34178 || index.count !== 178269
    || Object.keys(source.morphAttributes).length > 0 || source.groups.length > 1
    || Object.values(source.attributes).some(attribute => attribute.count < position.count)
    || Math.abs(size.x - 0.637) > 0.001 || Math.abs(size.y - 0.4188) > 0.001
    || Math.abs(size.z - 0.6605) > 0.001) return unchanged();

  // The broad tabletop occupies 20–30% of the source's vertical extent.
  // Keeping only complete triangles above this plane never cuts into the
  // observed upper head; the small open lower edge is seated inside the plinth.
  const cutoff = originalBounds.min.y + size.y * 0.30;
  const points = Array.from({ length: position.count }, (_, i) =>
    new Vector3(position.getX(i), position.getY(i), position.getZ(i)).applyMatrix4(mesh.matrixWorld));
  const kept: number[] = [];
  for (let i = 0; i < index.count; i += 3) {
    const a = index.getX(i); const b = index.getX(i + 1); const c = index.getX(i + 2);
    if (points[a]!.y >= cutoff && points[b]!.y >= cutoff && points[c]!.y >= cutoff) kept.push(a, b, c);
  }
  if (kept.length < index.count * 0.5) return unchanged();

  // Weld positions only for connectivity analysis; retained UV seam vertices
  // remain distinct. Remove only tiny isolated fragments outside the principal
  // head's bounds. Small components within the head are deliberately retained.
  const parents = new Int32Array(position.count);
  parents.fill(-1);
  const find = (value: number): number => {
    let root = value;
    while (parents[root] !== root) root = parents[root]!;
    while (value !== root) { const next = parents[value]!; parents[value] = root; value = next; }
    return root;
  };
  const join = (a: number, b: number) => { parents[find(a)] = find(b); };
  const welded = new Map<string, number>();
  for (const vertex of kept) {
    if (parents[vertex] !== -1) continue;
    parents[vertex] = vertex;
    const point = points[vertex]!;
    const key = [point.x, point.y, point.z].map(value => Math.round(value * 100000)).join(',');
    const other = welded.get(key);
    if (other === undefined) welded.set(key, vertex);
    else join(vertex, other);
  }
  for (let i = 0; i < kept.length; i += 3) { join(kept[i]!, kept[i + 1]!); join(kept[i]!, kept[i + 2]!); }
  const components = new Map<number, { indices: number[]; bounds: Box3 }>();
  for (let i = 0; i < kept.length; i += 3) {
    const root = find(kept[i]!);
    let component = components.get(root);
    if (!component) { component = { indices: [], bounds: new Box3() }; components.set(root, component); }
    for (let offset = 0; offset < 3; offset += 1) {
      const vertex = kept[i + offset]!;
      component.indices.push(vertex);
      component.bounds.expandByPoint(points[vertex]!);
    }
  }
  const ordered = [...components.values()].sort((a, b) => b.indices.length - a.indices.length);
  const principal = ordered[0];
  if (!principal || principal.indices.length < kept.length * 0.98) return unchanged();
  const protectedBounds = principal.bounds.clone().expandByScalar(0.015);
  const retained = ordered.flatMap(component => component.indices.length <= 300
    && !protectedBounds.intersectsBox(component.bounds) ? [] : component.indices);

  // Compact by original vertex index, not position: coincident UV/normal seam
  // vertices must stay distinct. No unused tabletop vertices remain for a later
  // computeBoundingBox(), SDK bounds pass or picking accelerator to rediscover.
  const remap = new Int32Array(position.count);
  remap.fill(-1);
  const vertices: number[] = [];
  const compactIndices = retained.map(vertex => {
    if (remap[vertex] === -1) { remap[vertex] = vertices.length; vertices.push(vertex); }
    return remap[vertex]!;
  });
  const preview = new BufferGeometry();
  preview.name = source.name;
  preview.userData = { ...source.userData };
  for (const [name, attribute] of Object.entries(source.attributes)) {
    const interleaved = 'isInterleavedBufferAttribute' in attribute;
    const stride = interleaved ? attribute.data.stride : attribute.itemSize;
    const offset = interleaved ? attribute.offset : 0;
    // Keep the exact typed-array format and normalized flag, including integer
    // colours/tangents; copying raw components avoids a normalization round-trip.
    const ArrayType = attribute.array.constructor as {
      new(length: number): { length: number; [index: number]: number };
    };
    const values = new ArrayType(vertices.length * attribute.itemSize);
    for (let destination = 0; destination < vertices.length; destination += 1) {
      const sourceOffset = vertices[destination]! * stride + offset;
      for (let component = 0; component < attribute.itemSize; component += 1) {
        values[destination * attribute.itemSize + component] = attribute.array[sourceOffset + component]!;
      }
    }
    const compact = new BufferAttribute(values, attribute.itemSize, attribute.normalized);
    compact.name = attribute.name;
    compact.setUsage(interleaved ? attribute.data.usage : attribute.usage);
    preview.setAttribute(name, compact);
  }
  preview.setIndex(compactIndices);
  preview.setDrawRange(0, retained.length);
  if (source.groups.length) {
    preview.addGroup(0, retained.length, source.groups[0]!.materialIndex);
  }
  preview.computeBoundingBox();
  preview.computeBoundingSphere();
  mesh.geometry = preview;
  const croppedBounds = new Box3().setFromObject(model);
  let disposed = false;
  return {
    bounds: croppedBounds,
    cropped: true,
    dispose() {
      if (disposed) return;
      disposed = true;
      if (mesh.geometry === preview) mesh.geometry = source;
      preview.dispose();
    },
  };
}
