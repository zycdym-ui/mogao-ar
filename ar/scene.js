import * as THREE from 'three';
import { MindARThree } from './mindar-image-three.prod.js';
import { loadAnimal } from './animal.js?v=deep-black';

const el = id => document.getElementById(id);
const designs = [
  {
    title: '人物壁画',
    description: '时间带从下方展开，群像抬升，人物标注随后亮起。注意姿态、持物和服饰怎样帮助你辨认角色。',
    frames: [
      [32,1210,2015,1415,.035,'slide'],
      [25,540,2014,1160,.19,'rise'],
      [118,220,1970,530,.095,'fade']
    ]
  },
  {
    title: '动物纹样',
    description: '崖壁和注释先出现。双环反向旋转，壁画、朝代、线稿和题解依次展开。可以移动手机观察前后层次。',
    frames: [
      [33,250,500,1395,.055,'slide'],
      [1128,795,2010,1280,.22,'rise'],
      [492,127,2020,810,.13,'turn']
    ]
  },
  {
    title: '窟顶题材',
    description: '先看两窟四坡索引，接着看中间的分层面积图。右列图表随后出现，可以继续对照题材和空间部位。',
    frames: [
      [20,1155,688,1410,.14,'slide'],
      [295,315,1650,1350,.2,'rise'],
      [1650,215,2030,1400,.12,'fade']
    ]
  }
];
const loader = new THREE.TextureLoader();
const active = new Map();
const reducedMotion = matchMedia('(prefers-reduced-motion: reduce)').matches;
let ar = null;

function makePlane(index, layerIndex, frame) {
  const [left, top, right, bottom, z, style] = frame;
  const texture = loader.load(new URL('layer'+index+layerIndex+'.webp',import.meta.url).href);
  texture.encoding = THREE.sRGBEncoding;
  const material = new THREE.MeshBasicMaterial({map:texture,transparent:true,depthWrite:false,opacity:0,side:THREE.DoubleSide});
  const mesh = new THREE.Mesh(new THREE.PlaneGeometry((right-left)/2048,(bottom-top)/2048),material);
  const x=(left+right-2048)/4096, y=(1448-top-bottom)/4096;
  mesh.renderOrder=layerIndex;
  mesh.visible=false;
  return {mesh,x,y,z,style};
}

function bindAnchor(index, animal) {
  const design=designs[index];
  const anchor=ar.addAnchor(index);
  const planes=animal?[]:design.frames.map((frame,j)=>makePlane(index,j,frame));
  if(animal)anchor.group.add(animal.group);
  planes.forEach(({mesh})=>anchor.group.add(mesh));
  const scene={anchor,planes,animal,start:0};
  anchor.onTargetFound=()=>{
    scene.start=performance.now();
    active.set(index,scene);
    updateControls();
  };
  anchor.onTargetLost=()=>{
    active.delete(index);
    updateControls();
  };
}

function updateControls() {
  const current=active.keys().next().value;
  const found=current!==undefined;
  el('reticle').hidden=found;
  el('controls').hidden=!found;
  el('tracking').value=found?'已识别 · '+designs[current].title:'请对准任意一张展板';
  el('info').hidden=true;
  el('detail').setAttribute('aria-expanded','false');
  if(found) {
    el('info-title').textContent=designs[current].title;
    el('info-text').textContent=designs[current].description;
  }
}

function animate(now) {
  for(const {planes,animal,start} of active.values()) {
    if(animal)animal.animate(now-start,reducedMotion);
    planes.forEach(({mesh,x,y,z,style},i)=>{
      const progress=reducedMotion?1:Math.min(1,Math.max(0,(now-start-i*640)/900));
      const rest=(1-progress)**3;
      mesh.visible=progress>0;
      mesh.material.opacity=1-rest;
      mesh.position.set(x-(style==='slide'?.14*rest:0),y-(style==='rise'?.1*rest:0),z*(1-rest)+.006*rest);
      mesh.scale.setScalar(1-(style==='fade'?.035:.16)*rest);
      mesh.rotation.y=style==='turn'?-rest*.65:0;
    });
  }
  ar.renderer.render(ar.scene,ar.camera);
}

el('start').addEventListener('click',async()=>{
  el('start').disabled=true;
  el('home').hidden=true;
  el('camera').hidden=false;
  try {
    if(!navigator.mediaDevices?.getUserMedia)throw Error('请用手机系统浏览器打开此页面，并允许使用相机。');
    ar=new MindARThree({
      container:el('camera'),
      imageTargetSrc:new URL('boards.mind',import.meta.url).href,
      maxTrack:1,uiLoading:'no',uiScanning:'no',uiError:'no',
      filterMinCF:.001,filterBeta:.025,missTolerance:8
    });
    ar.renderer.setPixelRatio(Math.min(devicePixelRatio,1.7));
    const animal=await loadAnimal();
    designs.forEach((_,i)=>bindAnchor(i,i===1?animal:null));
    await ar.start();
    el('tracking').value='请对准任意一张展板';
    ar.renderer.setAnimationLoop(animate);
  } catch(e) {
    ar?.video?.srcObject?.getTracks().forEach(track=>track.stop());
    el('camera').hidden=true;
    el('home').hidden=false;
    el('status').textContent=e.message||'相机未开启。请允许相机权限后再试。';
    el('start').disabled=false;
    el('start').textContent='重新打开页面';
    el('start').onclick=()=>location.reload();
  }
});
el('close').addEventListener('click',()=>{
  ar?.video?.srcObject?.getTracks().forEach(track=>track.stop());
  location.reload();
});
el('replay').addEventListener('click',()=>{for(const view of active.values())view.start=performance.now()});
el('detail').addEventListener('click',()=>{
  el('info').hidden=!el('info').hidden;
  el('detail').setAttribute('aria-expanded',String(!el('info').hidden));
});
