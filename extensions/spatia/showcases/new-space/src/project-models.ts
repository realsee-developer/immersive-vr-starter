import artworkOneUrl from '../artwork-1.glb?url';
import artworkThreeUrl from '../artwrok-3.glb?url';

export const projectModels = [
  { id: 'artwork-1', name: 'Artwork 1', fileName: 'artwork-1.glb', url: artworkOneUrl },
  { id: 'artwork-2', name: 'Artwork 2', fileName: 'artwork-2.glb', url: artworkOneUrl },
  { id: 'artwork-3', name: 'Artwork 3', fileName: 'artwrok-3.glb', url: artworkThreeUrl },
] as const;

export type ProjectModel = (typeof projectModels)[number];
