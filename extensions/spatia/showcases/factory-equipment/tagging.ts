import { anchors, type EquipmentAnchor } from './anchors.ts';
import { coordinateTarget, type Register, type RegisterRow } from './matching.ts';
export function fileAnchor(row:RegisterRow):EquipmentAnchor|undefined {
  if(!row.coordinates)return;
  const {panoIndex,yaw,pitch}=row.coordinates,long=yaw*Math.PI/180,lat=pitch*Math.PI/180;
  return {equipmentId:coordinateTarget(row.id),panoIndex,direction:[-Math.sin(long)*Math.cos(lat),-Math.sin(lat),-Math.cos(long)*Math.cos(lat)],labelSide:'right'};
}
export function generatedTags(register:Register,availablePanos:number[]) {
  return register.rows.flatMap((row)=>{
    const decision=register.decisions[row.id];
    if(!decision?.target||decision.status==='unresolved')return [];
    const anchor=decision.target===coordinateTarget(row.id)?fileAnchor(row):anchors.find(item=>item.equipmentId===decision.target);
    if(!anchor||!availablePanos.includes(anchor.panoIndex))return [];
    return [{row,decision,anchor:{...anchor,equipmentId:`TAG:${encodeURIComponent(row.id)}`}}];
  });
}
export const coordinateSample='id,name,category,description,panoIndex,yaw,pitch\nSAMPLE-POS-01,Example position,Equipment,Demo data: user-supplied position to review,0,113.25,7.66';
