import { useEffect, useRef, useState } from "react";
/** Equirectangular image tags retain a real 360° viewer, rather than flattening
 * the source image into a gallery photograph. */
export function PanoramaMedia({ url, cube }: { url: string; cube?: { right: string; left: string; up: string; down: string; front: string; back: string } }) {
  const host = useRef<HTMLDivElement>(null);
  const [failed, setFailed] = useState(false);
  const [loading, setLoading] = useState(true);
  useEffect(() => {
    let disposed = false;
    setLoading(true);
    setFailed(false);
    let cleanup = () => {};
    void import("three")
      .then((THREE) => {
        if (disposed || !host.current) return;
        const element = host.current;
        const renderer = new THREE.WebGLRenderer({ antialias: true });
        const scene = new THREE.Scene();
        const camera = new THREE.PerspectiveCamera(75, 1, 0.1, 100);
        const geometry = new THREE.SphereGeometry(10, 48, 32);
        geometry.scale(-1, 1, 1);
        const loaded = () => requestAnimationFrame(() => {
          if (!disposed) { setLoading(false); draw(); requestAnimationFrame(() => { if (!disposed) draw(); }); }
        });
        const texture = cube ? new THREE.CubeTextureLoader().load(
          [cube.right, cube.left, cube.up, cube.down, cube.front, cube.back],
          loaded, undefined, () => setFailed(true),
        ) : new THREE.TextureLoader().load(
          url,
          loaded,
          undefined,
          () => setFailed(true),
        );
        const material = new THREE.MeshBasicMaterial({ map: cube ? null : texture });
        if (cube) scene.background = texture;
        else scene.add(new THREE.Mesh(geometry, material));
        element.append(renderer.domElement);
        let x = 0,
          y = 0,
          last: [number, number] | null = null;
        function draw() {
          camera.rotation.set(y, x, 0, "YXZ");
          renderer.render(scene, camera);
        }
        const resize = new ResizeObserver(() => {
          renderer.setSize(element.clientWidth, element.clientHeight);
          camera.aspect = element.clientWidth / element.clientHeight;
          camera.updateProjectionMatrix();
          draw();
        });
        resize.observe(element);
        const down = (e: PointerEvent) => {
          last = [e.clientX, e.clientY];
          element.setPointerCapture(e.pointerId);
        };
        const move = (e: PointerEvent) => {
          if (!last) return;
          // Camera Euler angles use the opposite sign to a view direction.
          // Move the image with the pointer, matching the main panorama viewer.
          x += (e.clientX - last[0]) * 0.005;
          y = Math.max(-1.2, Math.min(1.2, y + (e.clientY - last[1]) * 0.005));
          last = [e.clientX, e.clientY];
          draw();
        };
        const up = () => {
          last = null;
        };
        const wheel = (e: WheelEvent) => {
          e.preventDefault();
          camera.fov = Math.max(40, Math.min(100, camera.fov + e.deltaY * 0.04));
          camera.updateProjectionMatrix();
          draw();
        };
        element.addEventListener("pointerdown", down);
        element.addEventListener("pointermove", move);
        element.addEventListener("pointerup", up);
        element.addEventListener("pointercancel", up);
        element.addEventListener("wheel", wheel, { passive: false });
        cleanup = () => {
          resize.disconnect();
          element.removeEventListener("pointerdown", down);
          element.removeEventListener("pointermove", move);
          element.removeEventListener("pointerup", up);
          element.removeEventListener("pointercancel", up);
          element.removeEventListener("wheel", wheel);
          geometry.dispose();
          material.dispose();
          texture.dispose();
          renderer.dispose();
          renderer.domElement.remove();
        };
      })
      .catch(() => setFailed(true));
    return () => {
      disposed = true;
      cleanup();
    };
  }, [url, cube]);
  return (
    <>
      <div
        ref={host}
        className="panorama-media"
        aria-label="Interactive panorama media. Drag to look around."
      />
      {failed ? (
        <p role="alert">Panorama could not load.</p>
      ) : loading ? (
        <p role="status">Loading 360° view…</p>
      ) : (
        <p>360° · Drag to look around</p>
      )}
    </>
  );
}
