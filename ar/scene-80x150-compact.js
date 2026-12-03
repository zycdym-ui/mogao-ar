import * as THREE from './three.module.js';
import { MindARThree } from './mindar-compat.js';
import { loadAnimal } from './animal-80x150-compat.js';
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
const waitForTarget='请对准整张展板';
const clamp=v=>Math.max(0,Math.min(1,v));

function createPanel({name,box:[l,t,r,b],time,depth:z,mode,duration,ink=0,scale=1}) {
  const map=loader.load(new URL('sequence/'+name+'.webp',import.meta.url).href);
  map.encoding=THREE.sRGBEncoding;
  map.anisotropy=4;
  const material=new THREE.MeshBasicMaterial({map,transparent:true,depthWrite:false,opacity:0,side:THREE.DoubleSide});
  const reveal={value:0};
  if(mode==='wipe'){
    material.onBeforeCompile=shader=>{
      shader.uniforms.edgeProgress=reveal;
      shader.vertexShader='varying vec2 vEdgeUv;\n'+shader.vertexShader.replace('#include <uv_vertex>','#include <uv_vertex>\nvEdgeUv=uv;');
      shader.fragmentShader='uniform float edgeProgress; varying vec2 vEdgeUv;\n'+shader.fragmentShader.replace(
        '#include <map_fragment>',
        '#include <map_fragment>\ndiffuseColor.a *= 1.0-smoothstep(edgeProgress-0.085,edgeProgress,vEdgeUv.x);'
      );
    };
  }
  if(ink)boostType(material,ink);
  const mesh=new THREE.Mesh(new THREE.PlaneGeometry((r-l)/width,(b-t)/width),material);
  mesh.visible=false;
  mesh.renderOrder=100+Math.floor(z*1000);
  return {name,mesh,x:(l+r-width)/(2*width),y:(height-t-b)/(2*width),top:(height/2-t)/width,
          bottom:(height/2-b)/width,time,z,mode,duration,reveal,scale};
}

function attachGuide(note,person,content){
  const x=note.x, endpoint=person.x, z=note.z-.004;
  const line=new THREE.Line(new THREE.BufferGeometry().setFromPoints([
    new THREE.Vector3(x,note.bottom,z),
    new THREE.Vector3(x,note.bottom-.012,z),
    new THREE.Vector3(endpoint,person.top-.012,z)
  ]),new THREE.LineBasicMaterial({color:0xb6845c,transparent:true,opacity:0,depthWrite:false}));
  line.visible=false;
  line.renderOrder=note.mesh.renderOrder-1;
  content.add(line);
  note.line=line;
}

function animatePanels(layers,animal,now) {
  if(!tracked)return;
  const elapsed=animationTime(now-startedAt);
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
      line.material.opacity=.67*(1-remaining);
      line.geometry.setDrawRange(0,progress<.33?1:progress<.64?2:3);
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
  get('tracking').value=value?'已识别展板':waitForTarget;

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

export async function openCamera({
  clickedAt=performance.now(), programReadyAt=performance.now()
}={}) {
  if(starting||session)return;
  starting=true;
  if(location.hash==='#paused')history.replaceState(null,'',location.pathname+location.search);
  get('home').hidden=true;
  cameraView.hidden=false;
  get('tracking').value='正在启动相机';
  const timing=get('startup-timing');
  const seconds=ms=>Math.max(0,ms/1000).toFixed(1)+' 秒';
  let videoReadyAt, trackerReadyAt, firstTargetAt;
  const showTiming=()=>{
    const parts=['程序等待 '+seconds(programReadyAt-clickedAt)];
    if(videoReadyAt!==undefined)parts.push('点击至相机 '+seconds(videoReadyAt-clickedAt));
    if(trackerReadyAt!==undefined)parts.push('识别初始化 '+seconds(trackerReadyAt-videoReadyAt));
    if(firstTargetAt!==undefined&&trackerReadyAt!==undefined)
      parts.push('首次识别 '+seconds(firstTargetAt-trackerReadyAt));
    timing.textContent=parts.join(' · ');
  };
  showTiming();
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
      fetch(new URL('sequence/timeline.json?v=final-board-8',import.meta.url)).then(response=>{
        if(!response.ok)throw Error('展板动效素材加载失败，请重试。');
        return response.json();
      })
    ]).then(assets=>({assets}),error=>({error}));
    const anchor=session.addAnchor(0);
    anchor.onTargetFound=()=>{firstTargetAt??=performance.now();};
    await Promise.race([cameraSession.start({
      signal:startup.signal,
      onVideoReady(){
        videoReadyAt=performance.now();
        showTiming();
        get('tracking').value='正在准备识别';
        message='展板识别加载超时，请检查网络后重试。';
      }
    }),aborted]);
    if(session!==cameraSession)return;
    trackerReadyAt=performance.now();
    showTiming();
    get('tracking').value=waitForTarget;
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
    anchor.onTargetFound=()=>{
      firstTargetAt??=performance.now();
      showTiming();
      setTracking(true);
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
  gestureTip.textContent='正在加载手势识别…';
  try{
    const {createHandControl}=await import('./hand-control.mjs?v=works-1');
    handControl=await createHandControl();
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
