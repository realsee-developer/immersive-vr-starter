import { teamScene } from '../../src/lib/showcase-scene.ts';
export interface Equipment {
  id: string;
  name: string;
  category: string;
  deviceIdentifier?: string;
  summary: string;
  function: string;
  location: string;
  safetyNotes: string[];
  demoData: true;
}

// Manually observed visual descriptions, not engineering identification.
// EQ-* identifiers and categories are authored demo metadata, not plant IDs.
const common = {
  function: 'Engineering function has not been verified. Confirm against the plant equipment register.',
  location: 'Capture point 01 · beside the yellow stairway. Floor designation unverified.',
  safetyNotes: ['No equipment-specific safety requirements have been verified.', 'This virtual checklist is a training interaction, not an operating or safety procedure.'],
  demoData: true as const,
};
export const equipment: Equipment[] = teamScene ? [] : [
  { ...common, id: 'EQ-01', name: 'Blue drive assembly', category: 'Equipment', summary: 'Blue housing on a concrete base, beside the left-hand pipework. Device type and service unverified.' },
  { ...common, id: 'EQ-02', name: 'Local panel assembly', deviceIdentifier: '24-214 73-10', category: 'Control panel', summary: 'Panel beside the blue drive. A nearby plate reads “24-214 73-10”, transcribed from capture point 02. Its engineering association and control functions are unverified.' },
  { ...common, id: 'EQ-03', name: 'Lower pipe assembly', category: 'Pipeline system', summary: 'Flanged pipe connection with a red handwheel, behind the smaller yellow steps.' },
  { ...common, id: 'EQ-04', name: 'Upper pipe assembly', category: 'Pipeline system', summary: 'Vertical fitting on the elevated horizontal pipe, above the main yellow stairs. Service unverified.' },
  { ...common, id: 'EQ-05', name: 'Red handwheel assembly', category: 'Pipeline system', summary: 'Red handwheel on the pipework immediately to the right of the yellow stairs.' },
  { ...common, id: 'EQ-06', name: 'Blue frame assembly', category: 'Equipment', summary: 'Large blue rectangular assembly beside the right-hand pipework. Model and engineering function unverified.' },
];
export const checklist = [
  'Locate the marked assembly in the panorama',
  'Review its visual description and data limitations',
  'Record a demo review outcome or a question',
];

export const scene = { resourceCode: '5Dy8KVlYEi1EW9iAoe', name: 'SODIUM SULFATE PLANT-copy' };
