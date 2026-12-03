import * as THREE from './three.module.js';
import { boostType } from './readable-ink.mjs';

const dirname=new URL('./animal/',import.meta.url);
const periods=['中唐','盛唐／初唐','西魏','西魏','北周','西魏','北魏','西魏','盛唐','北周','中唐'];
const ringStart=4100;
const blackIntroMs=1000;
const depthScale=1.85;
const durations={lift:740,draw:610,slide:710,orbit:690,fade:520};
const clamp01=v=>Math.max(0,Math.min(1,v));
const center=[3790,2685];
const colorStops=['#77342e','#af5c45','#ba9367','#746d50','#4e3b36','#77342e'];

function ringTexture() {
  const canvas=document.createElement('canvas');
  canvas.width=512;
  canvas.height=512;
  const ctx=canvas.getContext('2d');
  const gradient=ctx.createConicGradient(0,256,256);
  colorStops.forEach((color,index)=>gradient.addColorStop(index/(colorStops.length-1),color));
  ctx.fillStyle=gradient;
  ctx.fillRect(0,0,512,512);
  const map=new THREE.CanvasTexture(canvas);
  map.encoding=THREE.sRGBEncoding;
  return map;
}

export async function loadAnimal(layoutURL=new URL('layout.json',dirname),{backdropVisible=true}={}) {
  const response=await fetch(layoutURL);
  if(!response.ok) throw Error('动物纹样素材加载失败');
  const {size:[w,h],objects,photos}=await response.json();
  const tx=new THREE.TextureLoader();
  const group=new THREE.Group();
  const backdrop=new THREE.Mesh(
    new THREE.PlaneGeometry(1,h/w),
    new THREE.MeshBasicMaterial({color:0x000000,side:THREE.DoubleSide})
  );
  if(backdropVisible)group.add(backdrop);
  const point=(x,y)=>[(x-w/2)/w,(h/2-y)/w];
  const [cx,cy]=point(...center);
  function makeImage(w,h,map,order) {
    const material=new THREE.MeshBasicMaterial({map,transparent:true,depthWrite:false,opacity:0,side:THREE.DoubleSide});
    const mesh=new THREE.Mesh(new THREE.PlaneGeometry(w,h),material);
    mesh.renderOrder=order;
    mesh.visible=false;
    group.add(mesh);
    return mesh;
  }
  const layers=objects.map(({file,box:[l,t,r,b],time,depth,mode})=>{
    const map=tx.load(new URL(file,dirname).href);
    map.encoding=THREE.sRGBEncoding;
    const [x,y]=point((l+r)/2,(t+b)/2);
    const mesh=makeImage((r-l)/w,(b-t)/w,map,Math.round(depth*1000));
    const reveal={value:1};
    if(mode==='draw'){
      mesh.material.onBeforeCompile=shader=>{
        shader.uniforms.annotationReveal=reveal;
        shader.vertexShader='varying vec2 vAnnotationUv;\n'+shader.vertexShader.replace('#include <uv_vertex>','#include <uv_vertex>\nvAnnotationUv=uv;');
        shader.fragmentShader='uniform float annotationReveal; varying vec2 vAnnotationUv;\n'+shader.fragmentShader.replace(
          '#include <map_fragment>',
          '#include <map_fragment>\nfloat revealAxis = vAnnotationUv.x * 0.72 + (1.0 - vAnnotationUv.y) * 0.28;\ndiffuseColor.a *= 1.0 - smoothstep(annotationReveal - 0.18, annotationReveal, revealAxis);'
        );
      };
    }
    const textOnly=/^(title|annotation-|story-)/.test(file);
    if(textOnly)boostType(mesh.material,1.2);
    const scale=file==='title.webp'?1.13:textOnly?1.18:1;
    const delay=file.startsWith('story-')?220:file==='charts.webp'?430:0;
    return {mesh,x,y,time:time+delay,depth,mode,reveal,scale};
  });
  photos.forEach(([px,py],i)=>{
    const [x,y]=point(px*w/1000,py*w/1000);
    const canvas=document.createElement('canvas');
    canvas.width=256;
    canvas.height=104;
    const ctx=canvas.getContext('2d');
    ctx.fillStyle='rgba(27,16,14,0.86)';
    ctx.fillRect(5,6,246,92);
    ctx.strokeStyle='#b88665';
    ctx.lineWidth=3;
    ctx.strokeRect(5,6,246,92);
    ctx.font='800 48px system-ui, sans-serif';
    ctx.textAlign='center';
    ctx.textBaseline='middle';
    ctx.fillStyle='#f6ddc0';
    ctx.fillText(periods[i],128,53);
    const map=new THREE.CanvasTexture(canvas);
    map.encoding=THREE.sRGBEncoding;
    const mesh=makeImage(i===1?.067:.046,.021,map,100);
    layers.push({mesh,x:cx+(x-cx)*1.15,y:cy+(y-cy)*1.15,time:7730+i*185,depth:.10,mode:'fade',scale:1.16});
  });
  const ringMap=ringTexture();
  const rings=[[2321,2658,1,.31],[1452,1663,-1,.46]].map(([inner,outer,sign,opacity],i)=>{
    const geometry=new THREE.RingGeometry(inner/w,outer/w,128);
    const material=new THREE.MeshBasicMaterial({map:ringMap,transparent:true,depthWrite:false,side:THREE.DoubleSide,opacity:0});
    const mesh=new THREE.Mesh(geometry,material);
    mesh.position.set(cx,cy,(.016+i*.014)*depthScale);
    mesh.renderOrder=i+1;
    mesh.visible=false;
    group.add(mesh);
    return {mesh,sign,opacity};
  });

  function animate(elapsed,reducedMotion) {
    const timeAfterIntro=elapsed-blackIntroMs;
    for(const [i,{mesh,sign,opacity}] of rings.entries()){
      const time=timeAfterIntro-ringStart-i*130;
      mesh.visible=reducedMotion||time>=0;
      const settle=reducedMotion?1:1-(1-clamp01(time/930))**3;
      mesh.material.opacity=opacity*settle;
      mesh.scale.setScalar(.96+.04*settle);
      mesh.rotation.z=reducedMotion?0:sign*Math.max(0,time)*.00018;
    }
    for(const {mesh,x,y,time,depth,mode,reveal,scale} of layers) {
      const p=reducedMotion?1:clamp01((timeAfterIntro-time)/durations[mode]);
      const rest=(1-p)**3;
      mesh.visible=p>0;
      if(!mesh.visible)continue;
      mesh.material.opacity=1-(1-clamp01(p*1.7))**2;
      if(reveal)reveal.value=(1-rest)*1.19;
      let xNow=x,yNow=y;
      if(mode==='orbit'){
        const a=-.26*rest, dx=x-cx, dy=y-cy;
        xNow=cx+Math.cos(a)*dx-Math.sin(a)*dy;
        yNow=cy+Math.sin(a)*dx+Math.cos(a)*dy;
      }
      if(mode==='slide')xNow-=.055*rest;
      if(mode==='lift')yNow-=.042*rest;
      if(mode==='fade')yNow-=.012*rest;
      mesh.position.set(xNow,yNow,depthScale*(depth*(1-rest)+.012*rest));
      mesh.rotation.x=mode==='lift'?.13*rest:0;
      mesh.rotation.z=mode==='orbit'?-.12*rest:0;
      const settle=mode==='lift'||mode==='orbit'?Math.sin(Math.PI*p)*.016:0;
      mesh.scale.setScalar(scale*(1-(mode==='lift'?.11:mode==='orbit'?.16:0)*rest+settle));
    }
  }
  return {group,animate};
}
