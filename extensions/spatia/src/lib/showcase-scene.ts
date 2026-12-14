// Set only by the downloaded project's entry before the case modules load.
// The public portal keeps its fixed scene and never reads a selection from the URL.
export interface LocalScene {
  name: string
  ready: () => void
  readModel?: () => Promise<Blob>
  readScan?: () => Promise<Blob>
}
export let teamScene: LocalScene | undefined
export function useLocalScene(scene: LocalScene) {
  teamScene = scene
}
