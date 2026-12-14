import { Mesh, MeshBasicMaterial, PerspectiveCamera, Scene, SphereGeometry, Texture, WebGLRenderer } from 'three';

// Share camera orientation and field of view. Files stay in the browser.
export async function comparePhotos(files: Blob[]) {
  const images: HTMLImageElement[] = [];
  try {
    for (const file of files) {
      const image = new Image();
      images.push(image);
      image.src = URL.createObjectURL(file);
      await image.decode();
      if (image.naturalWidth !== 2 * image.naturalHeight || image.naturalWidth !== images[0]!.naturalWidth) throw new Error('Mismatched panoramas');
    }
  } catch (error) { images.forEach(image => URL.revokeObjectURL(image.src)); throw error; }
  const camera = new PerspectiveCamera(75, 1, 0.1, 10);
  const geometry = new SphereGeometry(2, 64, 40).scale(-1, 1, 1);
  const views = images.map(image => {
    const scene = new Scene();
    const renderer = new WebGLRenderer();
    const map = new Texture(image);
    map.needsUpdate = true;
    const material = new MeshBasicMaterial({ map });
    scene.add(new Mesh(geometry, material));
    const canvas = renderer.domElement;
    canvas.className = 'layer';
    canvas.onpointerdown = e => canvas.setPointerCapture(e.pointerId);
    canvas.onpointermove = e => {
      if (!canvas.hasPointerCapture(e.pointerId)) return;
      camera.rotation.order = 'YXZ';
      camera.rotation.y += e.movementX * 0.004;
      camera.rotation.x = Math.max(-1.55, Math.min(1.55, camera.rotation.x + e.movementY * 0.004));
      draw();
    };
    canvas.onwheel = e => {
      e.preventDefault();
      camera.fov = Math.min(110, Math.max(30, camera.fov + e.deltaY * 0.05));
      draw();
    };
    return { renderer, scene, canvas, dispose() { map.dispose(); material.dispose(); renderer.dispose(); URL.revokeObjectURL(image.src); } };
  });
  function draw() {
    for (const { renderer, scene, canvas } of views) {
      const {clientWidth: width, clientHeight: height} = canvas;
      if (!width || !height) continue;
      if (canvas.width !== width || canvas.height !== height) renderer.setSize(width, height, false);
      camera.aspect = width / height;
      camera.updateProjectionMatrix();
      renderer.render(scene, camera);
    }
  }
  const resize = new ResizeObserver(draw);
  resize.observe(views[0]!.canvas);
  return {
    draw, layers: views.map(view => view.canvas),
    dispose() { resize.disconnect(); views.forEach(view => view.dispose()); geometry.dispose(); },
  };
}
