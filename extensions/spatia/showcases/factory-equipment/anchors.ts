import { teamScene } from '../../src/lib/showcase-scene.ts';
export interface EquipmentAnchor {
  equipmentId: string;
  panoIndex: number;
  // Unit direction in the loaded scene's world coordinate frame. This is a
  // panorama annotation, NOT a surveyed 3D position or inferred device depth.
  direction: [number, number, number];
  labelSide: 'left' | 'right';
}
// Manually picked from the real scene at capture point 0 using Five's
// gesture raycaster. Model raycasting returned no surfaces at these points,
// so annotations are explicitly scoped to this panorama to avoid parallax.
export const anchors: EquipmentAnchor[] = teamScene ? [] : [
  { equipmentId: 'EQ-01', panoIndex: 0, direction: [-0.4044308887,-0.1892037029,0.8947835577], labelSide: 'right' },
  { equipmentId: 'EQ-02', panoIndex: 0, direction: [-0.2565864583,-0.0925763527,0.9620774440], labelSide: 'left' },
  { equipmentId: 'EQ-03', panoIndex: 0, direction: [-0.8006947421,-0.0224455886,0.5986519235], labelSide: 'left' },
  { equipmentId: 'EQ-04', panoIndex: 0, direction: [-0.8739072813,0.4802276470,0.0752826058], labelSide: 'right' },
  { equipmentId: 'EQ-05', panoIndex: 0, direction: [-0.9020214999,0.0858054321,-0.4230775833], labelSide: 'left' },
  { equipmentId: 'EQ-06', panoIndex: 0, direction: [-0.8622366777,-0.1088732520,-0.4946660760], labelSide: 'left' },
];
