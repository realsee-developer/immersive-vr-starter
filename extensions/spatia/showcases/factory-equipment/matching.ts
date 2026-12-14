import { equipment } from './catalog.ts';

export interface RegisterRow { id: string; name: string; category: string; location: string; description: string; coordinates?: { panoIndex:number; yaw:number; pitch:number }; }
export interface Decision { target: string; status: 'pending' | 'confirmed' | 'unresolved'; }
export interface Register { rows: RegisterRow[]; decisions: Record<string, Decision>; source: string; }
export const registerKey = 'equipment-register:5Dy8KVlYEi1EW9iAoe:v1';
export const emptyRegister = (): Register => ({rows:[],decisions:{},source:''});
export const sampleRegister = 'id,name,category,location,description\nDEMO-01,Blue drive assembly,Equipment,Left of the yellow stairs,Demo data: Function awaits engineer input\n24-214 73-10,Local panel assembly,Control panel,Near the yellow stairs,Demo data: Panel function unverified\nDEMO-03,Red handwheel assembly,Pipeline system,Right of the yellow stairs,Demo data: Pipe service unverified\nDEMO-04,Unlocated equipment,Equipment,Unknown area,Demo data: Check against the equipment register';

// CSV/Excel clipboard text only. No files or panorama pixels leave this browser.
export function parseRegister(text: string): RegisterRow[] {
  if(text.length>500000) throw new Error('Register too large. Limit it to 500 KB.');
  const input=text.replace(/^\uFEFF/,'');
  const delimiter=input.split(/\r?\n/,1)[0]?.includes('\t')?'\t':',';
  const rows:string[][]=[];let row:string[]=[],cell='',quoted=false;
  for(let i=0;i<input.length;i++) {
    const char=input[i];
    if(char==='"') {if(quoted&&input[i+1]==='"'){cell+='"';i++;}else quoted=!quoted;}
    else if(!quoted&&(char===delimiter||char==='\n'||char==='\r')) {
      row.push(cell.trim());cell='';
      if(char!==delimiter){if(row.some(Boolean))rows.push(row);row=[];if(char==='\r'&&input[i+1]==='\n')i++;}
    } else cell+=char;
  }
  if(quoted)throw new Error('Unclosed CSV quote. Check the file.');
  row.push(cell.trim());if(row.some(Boolean))rows.push(row);
  const headers=rows.shift()?.map(s=>s.toLowerCase())??[];
  const aliases={id:['id','设备编号','编号'],name:['name','设备名称','名称'],category:['category','类别','设备类别'],location:['location','位置','区域'],description:['description','function','功能描述','功能','描述']};
  const columns=Object.fromEntries(Object.entries(aliases).map(([key,names])=>[key,headers.findIndex(h=>names.includes(h))])) as Record<keyof typeof aliases,number>;
  if(columns.id<0||columns.name<0)throw new Error('Required columns: id and name (Chinese headers are also supported).');
  if(!rows.length||rows.length>200)throw new Error('Import between 1 and 200 equipment records.');
  const seen=new Set<string>();
  return rows.map((values,index)=>{
    const result=Object.fromEntries(Object.entries(columns).map(([key,col])=>[key,values[col]??''])) as unknown as RegisterRow;
    if(!result.id||!result.name)throw new Error(`Row ${index+2} is missing an equipment ID or name.`);
    if(Object.values(result).some(v=>typeof v==='string'&&v.length>2000))throw new Error(`A field in row ${index+2} is too long.`);
    const coords=['panoindex','yaw','pitch'].map(key=>values[headers.indexOf(key)]??'');
    if(coords.some(Boolean)) {
      if(!coords.every(value=>value.trim()!==''))throw new Error(`Row ${index+2}: supply panoIndex, yaw and pitch together.`);
      const [panoIndex,yaw,pitch]=coords.map(Number);
      const coordinates={panoIndex:panoIndex!,yaw:yaw!,pitch:pitch!};
      if(!validCoordinates(coordinates))throw new Error(`Row ${index+2}: invalid coordinates. Use a non-negative integer panoIndex, yaw -180 to 180 and pitch -85 to 85 degrees.`);
      result.coordinates=coordinates;
    }
    if(seen.has(result.id.toLowerCase()))throw new Error(`Duplicate equipment ID: ${result.id}`);
    seen.add(result.id.toLowerCase());return result;
  });
}
const normalize=(text:string)=>text.toLowerCase().replace(/[^\p{L}\p{N}]/gu,'');
const visualTerms:Record<string,string[]>={
  'EQ-01':['蓝色驱动','蓝色机组'], 'EQ-02':['面板','控制箱','控制柜'],
  'EQ-03':['下部管道','低位管道'], 'EQ-04':['上部管道','高位管道'],
  'EQ-05':['红色手轮','红手轮'], 'EQ-06':['蓝色框架','蓝框架'],
};
export function candidates(row:RegisterRow) {
  if(row.coordinates)return [{id:coordinateTarget(row.id),name:'Uploaded panorama coordinates',score:100,reasons:[`File position: panoIndex ${row.coordinates.panoIndex}, yaw ${row.coordinates.yaw}°, pitch ${row.coordinates.pitch}°. Position is user supplied, not visually verified.`]}];
  return equipment.map(item=>{
    let score=0;const reasons:string[]=[];
    if(item.deviceIdentifier&&normalize(row.id)===normalize(item.deviceIdentifier)){score+=100;reasons.push('ID matches nearby plate text; its equipment association still requires manual confirmation');}
    if(normalize(row.name)===normalize(item.name)){score+=50;reasons.push('Name matches a manually authored scene label');}
    else {
      const words=row.name.toLowerCase().split(/\W+/).filter(s=>s.length>2&&!['assembly','equipment','device','the'].includes(s));
      const hits=words.filter(word=>item.name.toLowerCase().includes(word));
      const chinese=visualTerms[item.id]?.filter(term=>row.name.includes(term))??[];
      if(hits.length||chinese.length){score+=(hits.length+chinese.length)*12;reasons.push(`Shared descriptive terms: ${[...hits,...chinese].join('、')}`);}
    }
    if(score&&row.category&&normalize(row.category)===normalize(item.category)){score+=5;reasons.push('Same category');}
    return {id:item.id,name:item.name,score,reasons};
  }).filter(item=>item.score>0).sort((a,b)=>b.score-a.score);
}
export function confirmMatch(register:Register,id:string,target:string):Register {
  if(!register.rows.some(row=>row.id===id)||!(equipment.some(item=>item.id===target)||register.rows.some(row=>row.id===id&&row.coordinates&&coordinateTarget(row.id)===target)))throw new Error('Select a valid equipment record and scene position.');
  const conflict=register.rows.find(row=>row.id!==id&&register.decisions[row.id]?.status==='confirmed'&&register.decisions[row.id]?.target===target);
  if(conflict)throw new Error(`This position is already linked to ${conflict.id}. Undo that match first.`);
  return {...register,decisions:{...register.decisions,[id]:{target,status:'confirmed'}}};
}
export function loadRegister():Register {
  const raw=localStorage.getItem(registerKey);if(!raw)return emptyRegister();
  const value=JSON.parse(raw) as Register;
  if(!Array.isArray(value.rows)||value.rows.length>200||typeof value.source!=='string'||!value.decisions)throw new Error('Could not read the saved register.');
  const ids=new Set<string>(),targets=new Set<string>();
  for(const row of value.rows){
    if(!row||!['id','name','category','location','description'].every(key=>{const field=row[key as keyof RegisterRow];return typeof field==='string'&&field.length<=2000;})||!row.id||!row.name||ids.has(row.id.toLowerCase())||(row.coordinates&&!validCoordinates(row.coordinates)))throw new Error('Invalid saved register format.');
    ids.add(row.id.toLowerCase());const decision=value.decisions[row.id];
    if(decision){if(!['pending','confirmed','unresolved'].includes(decision.status)||typeof decision.target!=='string'||(decision.target&&!equipment.some(e=>e.id===decision.target)&&!(row.coordinates&&coordinateTarget(row.id)===decision.target)))throw new Error('Invalid saved match format.');
      if(decision.status==='confirmed'){if(!decision.target||targets.has(decision.target))throw new Error('Saved matches contain a conflict.');targets.add(decision.target);}}
  }
  if(value.source === '内置示例 · Demo data') { value.rows = parseRegister(sampleRegister); value.source = 'Built-in sample · Demo data'; }
  if(value.source === '用户粘贴清单') value.source = 'Pasted register';
  return value;
}

export const coordinateTarget=(id:string)=>`FILE:${encodeURIComponent(id)}`;
export function validCoordinates(value:NonNullable<RegisterRow['coordinates']>) {
  return Number.isInteger(value.panoIndex)&&value.panoIndex>=0&&Number.isFinite(value.yaw)&&value.yaw>=-180&&value.yaw<=180&&Number.isFinite(value.pitch)&&value.pitch>=-85&&value.pitch<=85;
}

// Conservative deterministic proposals, never a claim of visual detection.
export function autoTag(rows:RegisterRow[],source:string,availablePanos:number[]):Register {
  const decisions:Record<string,Decision>={};
  for(const row of rows){
    const options=candidates(row),best=options[0],second=options[1];
    const supported=row.coordinates?availablePanos.includes(row.coordinates.panoIndex):!!best&&best.score>=12&&(!second||best.score-second.score>=10);
    decisions[row.id]={target:supported&&best?best.id:'',status:supported&&best?'pending':'unresolved'};
  }
  // Two imported records competing for one position need human review.
  for(const row of rows){const target=decisions[row.id]!.target;if(target&&rows.filter(other=>decisions[other.id]?.target===target).length>1){
    for(const other of rows)if(decisions[other.id]?.target===target)decisions[other.id]={target:'',status:'unresolved'};
  }}
  return {rows,source,decisions};
}
