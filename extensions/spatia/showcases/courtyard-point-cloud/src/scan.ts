import type { Room, Vec3, View, WallSegment } from './types.ts';

interface Place {
  index?: number;
  hotspot: Vec3;
  name: string;
  floor: string;
  photo?: string;
  thumb?: string;
  pano?: { a0: number; dir: number; estimated?: boolean };
}
interface Sampling {
  count: number;
  cloud: string;
  levels: string;
  classes: Record<'floor' | 'wall' | 'ceiling' | 'object' | 'foliage', number>;
}
interface ScanFile {
  units: string;
  axes: string;
  scans: number;
  sourcePoints: number;
  courtyard: Sampling & {
    format: string;
    mobile?: Sampling;
    processed: number;
    classified: number;
    places: Place[];
    floors: {id: number; name: string}[];
    walls: WallSegment[];
    projected: number;
    neutral: number;
  };
}

function decode(value: string) {
  return Uint8Array.from(atob(value), c => c.charCodeAt(0));
}

function jpeg(value?: string) {
  if (!value) return '';
  return URL.createObjectURL(new Blob([decode(value)], {type: 'image/jpeg'}));
}

/** All customer geometry and images come from the local converter, never remote file names. */
export function readScan(value: unknown, mobile = false) {
  const input = value as ScanFile;
  const data = input.courtyard;
  const sample = mobile && data?.mobile ? data.mobile : data;
  if (input.units !== 'm' || input.axes !== 'X,Z,-Y' || data?.format !== 'PCB3' ||
      !Number.isSafeInteger(sample.count) || sample.count < 1 || !Number.isSafeInteger(input.scans) ||
      input.scans < 1 || !Number.isSafeInteger(input.sourcePoints) || input.sourcePoints < data.processed ||
      !Number.isSafeInteger(data.processed) || data.processed < sample.count ||
      !Number.isSafeInteger(data.classified) || data.classified < 0 || data.classified > data.processed ||
      !sample.classes || Object.values(sample.classes).reduce((n, v) => n + v, 0) !== sample.count ||
      !Number.isSafeInteger(data.projected) || !Number.isSafeInteger(data.neutral) ||
      data.projected < 0 || data.neutral < 0 || data.projected + data.neutral > data.processed ||
      !Array.isArray(data.walls) || !Array.isArray(data.places) || !Array.isArray(data.floors) ||
      !data.walls.every(row => row.length === 7 && row.every(Number.isFinite))) {
    throw new Error('Reconvert this scan using scripts/convert-e57.py.');
  }
  const levels = decode(sample.levels);
  if (data.floors.some(f => !Number.isInteger(f.id) || f.id < 1 || f.id > 255 || typeof f.name !== 'string') ||
      levels.length !== (data.floors.length ? sample.count : 0)) throw new Error('Invalid floor assignments.');
  const rooms: Room[] = data.places.map((place, n) => {
    if (typeof place.name !== 'string' || !Array.isArray(place.hotspot) || place.hotspot.length !== 3 || !place.hotspot.every(Number.isFinite)) throw new Error('Invalid station.');
    const number = place.index == null ? '' : String(place.index + 1).padStart(2, '0');
    const photo = jpeg(place.photo);
    const zone = data.floors.find(f => f.name === place.floor);
    return {
      id: 'station-' + n, name: place.name ? `${place.name} ${number}`.trim() : '测站 ' + number,
      name_en: place.name ? `${place.name} ${number}`.trim() : 'Station ' + number,
      zone: zone ? 'level-' + zone.id : 'stations', level: zone?.id,
      desc: !photo ? '此位置没有关联的全景图。' : place.pano && !place.pano.estimated ? '扫描文件内的全景图。' : '全景图与测站已关联，图像朝向未标定。',
      desc_en: !photo ? 'No panorama for this location.' : place.pano && !place.pano.estimated ? 'Panorama from the scan.' : 'Station panorama · Image heading unverified.',
      photo, thumb: jpeg(place.thumb) || photo,
      hotspot: place.hotspot, center: place.hotspot, clipY: place.hotspot[1] + 1.2,
      pano: place.pano,
    };
  });
  return {
    scans: input.scans, sourcePoints: input.sourcePoints, projected: data.projected, neutral: data.neutral, rooms,
    cloud: decode(sample.cloud), count: sample.count, classes: sample.classes, classified: data.classified, levels, floors: data.floors, walls: data.walls,
  };
}
export type LocalScan = ReturnType<typeof readScan>;
export let localScan: LocalScan | undefined;
export function setLocalScan(data: LocalScan) { localScan = data; }

export function scanOverview(min: number[], max: number[], aspect: number): View {
  const target: Vec3 = [(min[0]+max[0])/2, (min[1]+max[1])/2, (min[2]+max[2])/2];
  const radius = Math.max(0.5, Math.hypot(max[0]-min[0],max[1]-min[1],max[2]-min[2])/2);
  const distance = radius / Math.sin(Math.atan(Math.tan(25*Math.PI/180) * Math.min(1, aspect)));
  return { target, pos: [target[0] + distance * 0.36, target[1] + distance * 0.62, target[2] + distance * 0.70] };
}
