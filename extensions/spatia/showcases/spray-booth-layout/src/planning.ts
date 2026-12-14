import { Box3, BufferGeometry, CylinderBufferGeometry, Group, Line, LineBasicMaterial, Mesh, MeshBasicMaterial, Vector3, type Geometry, type Material } from 'three';
import { loadGltf, type Five } from '@realsee/five';
import { captureImage } from './recipes/captureImage';

export type PlanningSummary = { routePoints: number; routeMeters: number; measurement: number | null };

export function createPlanning(five: Five, report: (text: string) => void, update: (summary: PlanningSummary) => void) {
  const overlay = new Group();
  five.scene.add(overlay);
  const route: Vector3[] = [], ruler: Vector3[] = [];
  const vehicle = new Group();
  let car: Awaited<ReturnType<typeof loadGltf>> | undefined;
  let frame = 0, disposed = false;
  function clearOverlay() {
    for (const item of [...overlay.children]) {
      overlay.remove(item);
      if (item instanceof Line || item instanceof Mesh) {
        (item.geometry as BufferGeometry | Geometry).dispose();
        const materials = Array.isArray(item.material) ? item.material as Material[] : [item.material as Material];
        materials.forEach(material => material.dispose());
      }
    }
  }
  function draw(points: Vector3[], color: number) {
    const raised = points.map(p => p.clone().add(new Vector3(0,.09,0)));
    if (raised.length>1) overlay.add(new Line(new BufferGeometry().setFromPoints(raised),new LineBasicMaterial({color,depthTest:false})));
    for (const p of raised) {
      const marker=new Mesh(new CylinderBufferGeometry(.14,.14,.04,12),new MeshBasicMaterial({color,depthTest:false}));
      marker.position.copy(p); overlay.add(marker);
    }
  }
  function refresh() {
    clearOverlay();
    draw(route, 0xffba38);
    draw(ruler, 0x65d9ff);
    five.needsRender = true;
    update({ routePoints: route.length, routeMeters: distance(route), measurement: ruler.length === 2 ? distance(ruler) : null });
  }
  function add(tool: 'route'|'measure', point: Vector3) {
    cancelAnimationFrame(frame);
    const list=tool==='route'?route:ruler;
    if (tool==='measure' && list.length===2) list.length=0;
    const previous = list.at(-1);
    if (previous && previous.distanceTo(point) <= .05) return;
    list.push(point.clone());refresh();
    if (tool === 'measure') report(list.length === 2 ? 'Measurement added.' : 'Select the end point.');
  }
  function distance(points: Vector3[]) {
    return points.reduce((n,p,i)=>{const prev=points[i-1];return n+(prev?p.distanceTo(prev):0);},0);
  }
  async function simulate(onComplete: () => void) {
    cancelAnimationFrame(frame);
    if (!car) {
      const loaded=await loadGltf(import.meta.env.BASE_URL + 'family-sedan.glb',{modelUpAxis:'Y',upAxis:'Y'});
      if(disposed || car){loaded.dispose();return;}
      car = loaded;
      // Five's rendered scene and this glTF both use Y as the vertical axis.
      const bounds = new Box3().setFromObject(loaded.scene);
      loaded.scene.position.y -= bounds.min.y;
      vehicle.add(loaded.scene);
      five.scene.add(vehicle);
    }
    if(disposed || !car) return;
    vehicle.visible = true;
    const points=route.map(p=>p.clone()), started=performance.now();
    const tick=(now:number)=>{
      let traveled=(now-started)*.001*1.4;
      for(let i=1;i<points.length;i++){
        const a=points[i-1]!,b=points[i]!,length=a.distanceTo(b);
        if(traveled<=length || i===points.length-1){
          vehicle.position.copy(a).lerp(b, Math.min(1, traveled / length));
          // The bonnet points along local +Z. Steer around Y in the floor's XZ plane.
          vehicle.rotation.y = Math.atan2(b.x - a.x, b.z - a.z);
          five.needsRender=true;
          if(traveled<length || i<points.length-1)frame=requestAnimationFrame(tick);
          else onComplete();
          return;
        }
        traveled-=length;
      }
    };
    report('Playing vehicle route preview…');frame=requestAnimationFrame(tick);
  }
  async function download() {
    const mode = five.state.mode;
    const shot=await captureImage(five);
    const image=await createImageBitmap(shot);
    const canvas=document.createElement('canvas');canvas.width=image.width;canvas.height=image.height+84;
    const ctx=canvas.getContext('2d')!;
    ctx.fillStyle='#17202a';ctx.fillRect(0,0,canvas.width,84);
    ctx.drawImage(image,0,84);image.close();
    ctx.fillStyle='#fff';ctx.font='bold 20px system-ui';ctx.fillText('Collision Repair Workshop · Planning Preview',18,28);
    ctx.fillStyle='#ffc75b';ctx.font='13px system-ui';ctx.fillText(
      `Route: ${distance(route).toFixed(2)} m   |   Reference measure: ${ruler.length===2?distance(ruler).toFixed(2)+' m':'—'}`,18,51);
    ctx.fillStyle='#c8d1da';ctx.fillText('Layout concept · Verify dimensions on site',18,72);
    const file=await new Promise<Blob|null>(r=>canvas.toBlob(r,'image/png'));
    if(!file)throw Error('PNG export failed');
    const url=URL.createObjectURL(file);const a=document.createElement('a');
    a.href=url;a.download=mode==='Topview'?'workshop-layout-top.png':'workshop-perspective.png';a.click();
    setTimeout(()=>URL.revokeObjectURL(url),3000);
  }
  return {add,simulate,download,clear(){
    cancelAnimationFrame(frame);route.length=ruler.length=0;
    vehicle.visible = false;refresh();report('Planning guides cleared.');
  },dispose(){
    disposed=true;cancelAnimationFrame(frame);clearOverlay();five.scene.remove(overlay);
    if(car){five.scene.remove(vehicle);car.dispose();}
  }};
}
