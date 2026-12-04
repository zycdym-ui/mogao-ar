import * as THREE from 'three';
import { MindARThree } from './mindar-image-three.prod.js?v=startup-1';
import { loadAnimal } from './animal-80x150.js?v=readable-6';
import { boostType } from './readable-ink.mjs';
import { animationTime } from './playback-clock.mjs?v=works-1';

const get=id=>document.getElementById(id);
const cameraView=get('camera');
const reduce=matchMedia('(prefers-reduced-motion: reduce)').matches;
const loader=new THREE.TextureLoader();
let session=null, starting=false, startedAt=0, tracked=false;
let handControl=null, lostAt=0;
const gestureButton=get('gesture'), gestureTip=get('gesture-tip');
const ratio=150/80, width=416, height=780;
const animalDelay=0;
const waitForTarget='请对准 80 × 150 cm 展板';
const clamp=v=>Math.max(0,Math.min(1,v));

const atlases={
  people:{file:'people-source.webp',width:2048,height:462},
  dynasty:{file:'dynasty-source.webp',width:2048,height:1218}
};
function atlasTexture(name){
  const atlas=atlases[name];
  atlas.texture??=loader.load(new URL(atlas.file,import.meta.url).href);
  return atlas.texture;
}
const fragmentGrades={
  noteText:`float textIntensity=dot(diffuseColor.rgb,vec3(.2126,.7152,.0722));
    float textMask=smoothstep(.16,.52,textIntensity);
    diffuseColor.a*=textMask;
    diffuseColor.rgb=vec3(.96,.89,.76);`,
  people:`float muralLight=dot(diffuseColor.rgb,vec3(.2126,.7152,.0722));
    diffuseColor.rgb=clamp(mix(vec3(muralLight),diffuseColor.rgb,1.28)*vec3(1.11,1.07,1.045),0.0,1.0);`,
  shadow:`diffuseColor.a*=1.0-diffuseColor.r; diffuseColor.rgb=vec3(.008,.003,.002);`,
  wave:`float colored=max(diffuseColor.r,max(diffuseColor.g,diffuseColor.b))-min(diffuseColor.r,min(diffuseColor.g,diffuseColor.b));
    diffuseColor.a*=smoothstep(.012,.125,colored);
    diffuseColor.rgb*=vec3(.92,.72,.59);`,
  veil:`diffuseColor.a*=(1.0-diffuseColor.r)*.38; diffuseColor.rgb=vec3(.04,.022,.015);`,
  axis:`float ink=1.0-min(diffuseColor.r,min(diffuseColor.g,diffuseColor.b));
    diffuseColor.a*=smoothstep(.012,.22,ink);
    diffuseColor.rgb=mix(vec3(.98,.95,.82),diffuseColor.rgb,smoothstep(.2,.62,ink));`
};
function createPanel({name,box:[l,t,r,b],time,depth:z,mode,duration,ink=0,scale=1,atlas,crop,grade}) {
  const map=atlas?atlasTexture(atlas):loader.load(new URL('sequence/'+name+'.webp',import.meta.url).href);
  map.encoding=THREE.sRGBEncoding;
  map.anisotropy=4;
  const material=new THREE.MeshBasicMaterial({map,transparent:true,depthWrite:false,opacity:0,side:THREE.DoubleSide});
  if(mode==='note')grade='noteText';
  const reveal={value:0};
  if(crop||grade||mode==='wipe'){
    material.onBeforeCompile=shader=>{
      shader.uniforms.edgeProgress=reveal;
      shader.vertexShader='varying vec2 vEdgeUv;\n'+shader.vertexShader.replace('#include <uv_vertex>','#include <uv_vertex>\nvEdgeUv=uv;');
      const wipe=mode==='wipe'?'diffuseColor.a *= 1.0-smoothstep(edgeProgress-0.085,edgeProgress,vEdgeUv.x);':'';
      let mapFragment='#include <map_fragment>';
      if(crop){
        const [left,top,right,bottom]=crop;
        const {width,height}=atlases[atlas];
        const coords=[left/width,1-bottom/height,(right-left)/width,(bottom-top)/height].map(n=>n.toFixed(7));
        const neighborMask=name==='figure-5'
          ? 'atlasPixel.a*=1.0-step(1270.0/2048.0,atlasUv.x)*step(1.0-330.0/462.0,atlasUv.y);'
          : name==='figure-6'
            ? 'atlasPixel.a*=1.0-step(atlasUv.x,1287.0/2048.0)*step(atlasUv.y,1.0-330.0/462.0);'
            : '';
        mapFragment=`vec2 atlasUv=vec2(${coords[0]},${coords[1]})+vEdgeUv*vec2(${coords[2]},${coords[3]});
          vec4 atlasPixel=texture2D(map,atlasUv);
          ${neighborMask}
          diffuseColor*=atlasPixel;`;
      }
      shader.fragmentShader='uniform float edgeProgress; varying vec2 vEdgeUv;\n'+shader.fragmentShader.replace(
        '#include <map_fragment>',mapFragment+'\n'+(fragmentGrades[grade]||'')+'\n'+wipe
      );
    };
  }
  if(crop||grade)material.customProgramCacheKey=()=>name;
  if(ink&&mode!=='note')boostType(material,ink);
  const mesh=new THREE.Mesh(new THREE.PlaneGeometry((r-l)/width,(b-t)/width),material);
  mesh.visible=false;
  mesh.renderOrder=100+Math.floor(z*1000);
  return {name,mesh,x:(l+r-width)/(2*width),y:(height-t-b)/(2*width),top:(height/2-t)/width,
          bottom:(height/2-b)/width,time,z,mode,duration,reveal,scale};
}

function attachGuide(note,person,content){
  const start=new THREE.Vector3(note.x,note.bottom-.006,note.z-.004);
  const end=new THREE.Vector3(person.x,person.top+.012,note.z-.004);
  if(end.y>=start.y)return;
  const line=new THREE.Line(new THREE.BufferGeometry().setFromPoints([start,end]),
    new THREE.LineDashedMaterial({color:0xc8a982,transparent:true,opacity:0,depthWrite:false,dashSize:.004,gapSize:.005}));
  line.computeLineDistances();
  line.visible=false;
  line.renderOrder=note.mesh.renderOrder-1;
  content.add(line);
  note.line=line;
}

function animatePanels(layers,animal,now) {
  if(!tracked)return;
  const sinceRecognition=now-startedAt;
  // Keep the one-second opening, then play the staged reveals 25% faster.
  const elapsed=animationTime(Math.min(sinceRecognition,1000)+Math.max(0,sinceRecognition-1000)*1.25);
  animal.animate(elapsed-animalDelay,reduce);
  for(const {mesh,x,y,time,z,mode,duration,reveal,line,scale} of layers){
    const progress=reduce?1:clamp((elapsed-time)/duration);
    const remaining=(1-progress)**3;
    mesh.visible=progress>0;
    mesh.material.opacity=1-remaining;
    const isPerson=mode==='person', isWipe=mode==='wipe';
    if(isWipe)reveal.value=1.085*(1-remaining);
    mesh.position.set(x-(isPerson?.064*remaining:0),y-(mode==='lift'?.038*remaining:0),z+(isPerson?.15*remaining:-.02*remaining));
    mesh.rotation.x=mode==='lift'?.13*remaining:0;
    mesh.scale.setScalar(scale*(1+(isPerson?.40:mode==='lift'?-.08:0)*remaining));
    if(line){
      line.visible=mesh.visible;
      line.material.opacity=.34*(1-remaining);
    }
  }
}

function stopGestures(){
  handControl?.close();
  handControl=null;
  gestureButton.textContent='开启手势';
  gestureButton.setAttribute('aria-pressed','false');
  gestureTip.hidden=true;
}

function moveWithHands(content,video,now){
  let depth=1,zoom=1;
  if(handControl){
    if(!tracked||get('reader').open)return;
    try{
      const result=handControl.update(video,now,{zoom:content.scale.x,depth:content.scale.z});
      if(gestureTip.textContent!==result.mode)gestureTip.textContent=result.mode;
      if(result.hold)return;
      ({depth,zoom}=result);
    }catch{
      stopGestures();
      gestureTip.hidden=false;
      gestureTip.textContent='手势识别已停止，可以继续观看展板。';
    }
  }
  content.scale.z+=(depth-content.scale.z)*.24;
  content.scale.x+=(zoom-content.scale.x)*.24;
  content.scale.y=content.scale.x;
}

function setTracking(value) {
  const now=performance.now();
  if(!value&&tracked)lostAt=now;
  if(value&&!tracked){
    if(!startedAt)startedAt=now;
    else if(lostAt)startedAt+=now-lostAt;
    lostAt=0;
  }
  tracked=value;
  get('reticle').hidden=value;
  get('controls').hidden=!value;
  gestureTip.hidden=!value||(!handControl&&!gestureButton.disabled);
  get('info').hidden=true;
  get('detail').setAttribute('aria-expanded','false');
  get('tracking').value=value?'已识别 · 莫高窟壁画图谱':waitForTarget;

}

function release() {
  stopGestures();
  session?.renderer.setAnimationLoop(null);
  session?.controller?.dispose();
  session?.video?.srcObject?.getTracks().forEach(track=>track.stop());
  session?.video?.remove();
  session?.renderer.domElement.remove();
  session?.cssRenderer.domElement.remove();
  session?.renderer.dispose();
  session=null;
}

export async function openCamera() {
  if(starting||session)return;
  starting=true;
  if(location.hash==='#paused')history.replaceState(null,'',location.pathname+location.search);
  get('home').hidden=true;
  cameraView.hidden=false;
  get('tracking').value='正在打开相机，请允许相机访问';
  const startup=new AbortController();
  let message='相机启动超时，请确认已允许相机访问，或用 Safari / Chrome 打开后重试。';
  const timeout=setTimeout(()=>startup.abort(new Error(message)),18000);
  const aborted=new Promise((_,reject)=>startup.signal.addEventListener('abort',()=>reject(startup.signal.reason),{once:true}));
  try{
    if(!navigator.mediaDevices?.getUserMedia)throw Error('请在手机系统浏览器中打开网页并允许相机访问。');
    session=new MindARThree({
      container:cameraView,imageTargetSrc:new URL('board-final-80x150.mind?v=1',import.meta.url).href,
      maxTrack:1,uiLoading:'no',uiScanning:'no',uiError:'no',
      filterMinCF:.002,filterBeta:.035,missTolerance:8
    });
    const pixelBudget=2200000;
    const pixelRatio=Math.min(devicePixelRatio,2.35,Math.sqrt(pixelBudget/(cameraView.clientWidth*cameraView.clientHeight)));
    session.renderer.setPixelRatio(pixelRatio);

    const cameraSession=session;
    const art=Promise.all([
      loadAnimal(undefined,{backdropVisible:false}),
      fetch(new URL('sequence-layers.json',import.meta.url)).then(response=>{
        if(!response.ok)throw Error('展板动效素材加载失败，请重试。');
        return response.json();
      })
    ]).then(assets=>({assets}),error=>({error}));
    const anchor=session.addAnchor(0);
    await Promise.race([cameraSession.start({
      signal:startup.signal,
      onVideoReady(){
        get('tracking').value='正在准备展板识别';
        message='展板识别加载超时，请检查网络后重试。';
      }
    }),aborted]);
    if(session!==cameraSession)return;
    const {assets,error}=await Promise.race([art,aborted]);
    if(error)throw error;
    const [animal,timeline]=assets;
    animal.group.scale.setScalar(1.061313);
    animal.group.position.set(-0.027561,0.558725,.018);
    animal.group.visible=true;
    const background=new THREE.Mesh(new THREE.PlaneGeometry(1,ratio),new THREE.MeshBasicMaterial({color:0x000000,side:THREE.DoubleSide}));
    const content=new THREE.Group();
    anchor.group.add(background,content);
    content.add(animal.group);
    const layers=timeline.map(createPanel);
    const byName=new Map(layers.map(layer=>[layer.name,layer]));
    for(let i=1;i<=9;i++)attachGuide(byName.get('note-'+i),byName.get('figure-'+i),content);
    layers.forEach(({mesh})=>content.add(mesh));
    let handPreloadScheduled=false;
    anchor.onTargetFound=()=>{
      setTracking(true);
      if(!handPreloadScheduled){
        handPreloadScheduled=true;
        setTimeout(()=>{
          if(session!==cameraSession||navigator.connection?.saveData)return;
          import('./hand-control-preload.mjs').then(module=>module.prepareHandAssets()).catch(()=>{});
        },1800);
      }
    };
    anchor.onTargetLost=()=>setTracking(false);
    if(anchor.visible)anchor.onTargetFound();
    else setTracking(false);
    cameraSession.renderer.setAnimationLoop(now=>{
      animatePanels(layers,animal,now);
      moveWithHands(content,cameraSession.video,now);
      cameraSession.renderer.render(cameraSession.scene,cameraSession.camera);
    });
  }catch(error){
    release();
    cameraView.hidden=true;
    get('home').hidden=false;
    get('status').textContent=error?.name==='NotAllowedError'
      ? '相机权限未开启，请在浏览器设置中允许相机，再重试。'
      : error?.name==='NotReadableError' || error?.name==='NotFoundError'
        ? '相机不可用，请关闭其他占用相机的应用后重试。'
        : error?.message?.includes('WebGL')
          ? '浏览器无法启动 AR 图形，请用手机 Safari 或 Chrome 打开后重试。'
          : error?.message||'相机启动失败，请用手机系统浏览器重试。';
  }finally{
    clearTimeout(timeout);
    starting=false;
  }
}
get('close').addEventListener('click',()=>{location.reload()});
gestureButton.addEventListener('click',async()=>{
  if(handControl){stopGestures();return;}
  gestureButton.disabled=true;
  gestureTip.hidden=false;
  gestureTip.textContent='正在下载手势模型，可继续观看展板。';
  try{
    const {createHandControl}=await import('./hand-control-preload.mjs');
    handControl=await createHandControl(()=>{
      gestureTip.textContent='正在初始化手势识别…';
    });
    gestureButton.textContent='关闭手势';
    gestureButton.setAttribute('aria-pressed','true');
    gestureTip.textContent='把手放入镜头，同时保留展板';
    gestureTip.hidden=!tracked;
  }catch{
    gestureTip.textContent='暂时无法开启手势，可以继续观看展板。';
  }finally{gestureButton.disabled=false;}
});
get('replay').addEventListener('click',()=>{startedAt=performance.now()});
get('detail').addEventListener('click',()=>{
  get('info').hidden=!get('info').hidden;
  get('detail').setAttribute('aria-expanded',String(!get('info').hidden));
});
