import * as THREE from 'three'
import type { KTX2Loader } from 'three/addons/loaders/KTX2Loader.js'
import { OrbitControls } from 'three/addons/controls/OrbitControls.js'
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js'
import { DRACOLoader } from 'three/addons/loaders/DRACOLoader.js'
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js'

// The already-published, reviewed browser derivative of the upstream case.
// The editable .blend and full physics USDZ remain separate downloads.
export const modelUrl = 'https://realsee-developer.github.io/realsee-astra-blender/assets/reconstruction_web.glb'
export async function loadModel(mount: HTMLElement, progress: (value: number) => void, localFile?: File) {
  const renderer = new THREE.WebGLRenderer({ antialias: true })
  renderer.setPixelRatio(Math.min(devicePixelRatio, 1.5))
  renderer.toneMapping = THREE.ACESFilmicToneMapping
  renderer.domElement.setAttribute('aria-label', 'Reconstructed Blender space. Drag to orbit, scroll to zoom.')
  mount.append(renderer.domElement)
  const scene = new THREE.Scene()
  scene.background = new THREE.Color('#f4f6f8')
  const room = new RoomEnvironment()
  const pmrem = new THREE.PMREMGenerator(renderer)
  const environment = pmrem.fromScene(room, 0.04)
  scene.environment = environment.texture
  room.dispose(); pmrem.dispose()
  scene.add(new THREE.HemisphereLight(0xffffff, 0x8496ad, 1))
  const sun = new THREE.DirectionalLight(0xffffff, 2)
  sun.position.set(5, 12, 8); scene.add(sun)
  const camera = new THREE.PerspectiveCamera(45, 1, 0.01, 1000)
  const controls = new OrbitControls(camera, renderer.domElement)
  controls.maxPolarAngle = Math.PI / 2 - 0.01
  controls.listenToKeyEvents(mount)
  const render = () => { if (mount.clientWidth && mount.clientHeight) renderer.render(scene, camera) }
  controls.addEventListener('change', render)
  const decoder = new DRACOLoader().setDecoderPath(`${import.meta.env.BASE_URL}draco/`).setWorkerLimit(2)
  let ktx: KTX2Loader | undefined
  let model: THREE.Group | undefined
  let resize: ResizeObserver | undefined
  const dispose = () => {
    resize?.disconnect(); controls.dispose(); decoder.dispose(); environment.dispose()
    model?.traverse(object => {
      if (!(object instanceof THREE.Mesh)) return
      const mesh = object as THREE.Mesh<THREE.BufferGeometry, THREE.Material | THREE.Material[]>
      mesh.geometry.dispose()
      const materials = Array.isArray(mesh.material) ? mesh.material : [mesh.material]
      for (const material of materials) {
        for (const value of Object.values(material)) if (value instanceof THREE.Texture) value.dispose()
        material.dispose()
      }
    })
    renderer.dispose(); renderer.domElement.remove()
  }
  try {
    const manager = new THREE.LoadingManager()
    if (localFile) manager.setURLModifier(url => {
      if (['basis_transcoder.js', 'basis_transcoder.wasm'].some(file => url === `${import.meta.env.BASE_URL}basis/${file}`)) return url
      if (!url.startsWith('blob:') && !url.startsWith('data:')) throw new Error('External GLB assets are not supported')
      return url
    })
    const loader = new GLTFLoader(manager).setDRACOLoader(decoder)
    if (localFile) {
      const [{ MeshoptDecoder }, { KTX2Loader }] = await Promise.all([
        import('three/addons/libs/meshopt_decoder.module.js'),
        import('three/addons/loaders/KTX2Loader.js'),
      ])
      ktx = new KTX2Loader(manager).setTranscoderPath(`${import.meta.env.BASE_URL}basis/`).detectSupport(renderer)
      loader.setMeshoptDecoder(MeshoptDecoder).setKTX2Loader(ktx)
    }
    const bytes = localFile && await localFile.arrayBuffer()
    if (bytes && (bytes.byteLength < 12 || new DataView(bytes).getUint32(0, true) !== 0x46546c67)) throw new Error('Expected GLB')
    const gltf = bytes ? await loader.parseAsync(bytes, '') : await loader.loadAsync(modelUrl, event => { if (event.total) progress(event.loaded / event.total) })
    decoder.dispose(); model = gltf.scene
    const bounds = new THREE.Box3().setFromObject(model)
    const center = bounds.getCenter(new THREE.Vector3())
    const radius = bounds.getSize(new THREE.Vector3()).length() / 2
    if (!Number.isFinite(radius) || radius <= 0) throw new Error('Empty model')
    model.position.sub(center); scene.add(model)
    camera.near = radius / 1000; camera.far = radius * 50
    controls.minDistance = radius * 0.08; controls.maxDistance = radius * 8
    let plan = false
    const fit = () => {
      const distance = radius / Math.sin(THREE.MathUtils.degToRad(camera.fov / 2)) / Math.min(camera.aspect, 1) * 1.08
      camera.position.copy(new THREE.Vector3(...(plan ? [0, 1, 0.001] as const : [0.75, 1.05, 1] as const)).normalize().multiplyScalar(distance))
      controls.target.set(0, 0, 0); controls.update(); render()
    }
    const size = () => {
      if (!mount.clientWidth || !mount.clientHeight) return
      renderer.setSize(mount.clientWidth, mount.clientHeight)
      camera.aspect = mount.clientWidth / mount.clientHeight; camera.updateProjectionMatrix(); render()
    }
    resize = new ResizeObserver(size); resize.observe(mount)
    size(); fit()
    return { reset: () => { plan = false; fit() }, plan: () => { plan = true; fit() }, dispose }
  } catch (error) { dispose(); throw error } finally { ktx?.dispose() }
}
