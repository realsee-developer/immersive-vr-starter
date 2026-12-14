import { exhibitionName, type ExhibitionScene } from '../shared/exhibition-scene.ts';
import { projectModels } from './project-models';
import { readStoredModelItem } from './model-transform';
import type { ModelItem } from './model-contracts';

export interface Exhibit {
  id: string; title: string; titleEn: string; subtitle: string; subtitleEn: string;
  description: string; descriptionEn: string; details: string[]; detailsEn: string[];
  sourceUrl: string; sourceLabel: string; category: string; categoryEn: string; color: string;
}
export const exhibitCatalog: Exhibit[] = [
  { id: 'artwork-1', title: '南方古猿 · 面部', titleEn: 'Australopithecus · Face', subtitle: '观察眉骨、眼眶和颌部的比例', subtitleEn: 'Australopithecus reconstruction',
    category: '复原像', categoryEn: 'Reconstruction', color: '#b1865d',
    description: '从眉骨沿着鼻梁看到下颌，留意面部各部分的比例。下一站展示同一复原像的另一件实例，你可以换个方向比较。',
    descriptionEn: 'Follow the brow down to the jaw and compare the proportions of the face. At the next stop you can examine a second instance of the same reconstruction from another angle.',
    details: ['比较眼眶的宽度与下颌的宽度。', '这是一件复原像，具体物种和年代尚未确认。'],
    detailsEn: ['Compare the width of the eye sockets with the jaw.', 'The exact species and age of this reconstruction are unconfirmed.'],
    sourceUrl: 'https://humanorigins.si.edu/evidence/human-fossils/species/australopithecus-afarensis', sourceLabel: 'Smithsonian · Human Origins' },
  { id: 'artwork-2', title: '南方古猿 · 轮廓', titleEn: 'Australopithecus · Profile', subtitle: '从另一处展位观察同一复原像', subtitleEn: 'The same bust from a second position',
    category: '复原像', categoryEn: 'Reconstruction', color: '#967b61',
    description: '第二件展品使用与第一件相同的模型。沿着额头、眉骨和下颌的外缘观察，换一个站位，看看轮廓如何变化。',
    descriptionEn: 'This is a second instance of the first model. Trace the outline of the forehead, brow and chin, then move to a nearby viewpoint to see how it changes.',
    details: ['比较眉骨和下颌向前突出的程度。', '对照第一站，观察视角对面部比例的影响。'],
    detailsEn: ['Look at how far the brow and jaw project.', 'Compare the proportions with the first stop.'],
    sourceUrl: 'https://humanorigins.si.edu/evidence/human-fossils/species/australopithecus-africanus', sourceLabel: 'Smithsonian · Human Origins' },
  { id: 'artwork-3', title: '非洲象', titleEn: 'African elephant', subtitle: '观察象鼻、耳朵与象牙', subtitleEn: 'Study the trunk, ears and tusks',
    category: '动物模型', categoryEn: 'Animal model', color: '#78816a',
    description: '非洲象用长鼻嗅闻和取食，宽大的耳朵帮助身体散热。这件模型在两个展厅采用了不同的展示比例。',
    descriptionEn: 'African elephants use their trunks to smell and feed. Their large ears help release heat. The model is displayed at a different scale in each space.',
    details: ['沿着弯曲的象鼻找到两侧的象牙。', '切换展厅，比较模型和周围空间的比例。'],
    detailsEn: ['Follow the curve of the trunk to the tusks.', 'Switch spaces to compare the model with its surroundings.'],
    sourceUrl: 'https://naturalhistory.si.edu/exhibits/african-bush-elephant', sourceLabel: 'Smithsonian · Natural History' },
];

export interface ExhibitionLayout { version: number; resourceCode: string; title: string; items: ModelItem[] }
export interface ProjectModelEntry extends ModelItem { url: string; fileName: string }
export function readExhibitionLayout(value: unknown, scene: ExhibitionScene): ExhibitionLayout {
  const input = value as Partial<ExhibitionLayout> | null;
  if (!input || !Number.isSafeInteger(input.version) || input.version! < 1 || input.resourceCode !== scene.resourceCode || !Array.isArray(input.items) || input.items.length > 3) throw new Error('展厅布局文件无效。');
  const items = input.items.map(readStoredModelItem);
  if (new Set(items.map(item => item.id)).size !== items.length || items.some(item => !projectModels.some(model => model.id === item.id))) throw new Error('展厅布局包含未知或重复模型。');
  return { version: input.version!, resourceCode: input.resourceCode, title: exhibitionName.zh, items };
}
export function projectEntries(layout: ExhibitionLayout): ProjectModelEntry[] {
  return layout.items.map(item => { const asset = projectModels.find(model => model.id === item.id)!; return { ...item, url: asset.url, fileName: asset.fileName }; });
}
