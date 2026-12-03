const dist=(a,b)=>Math.hypot(a.x-b.x,a.y-b.y);
const clamp=value=>Math.min(1,Math.max(0,value));
const center=hand=>({x:(hand[0].x+hand[9].x)/2,y:(hand[0].y+hand[9].y)/2});
export const resting={depth:1,zoom:1,hold:false,mode:'把手放进镜头，同时保留展板'};

export function mapHands(hands,previous=resting) {
  const first=hands?.[0];
  if(!first)return {...previous,hold:true,mode:resting.mode};
  if(hands[1]){
    const spread=clamp((dist(center(first),center(hands[1]))-.11)/.42);
    return {...previous,depth:1+spread,hold:false,mode:'双手拉开调层距，最高 2 倍'};
  }
  const wrist=first[0];
  const openness=[[8,5],[12,9],[16,13],[20,17]].reduce((sum,[tip,base])=>{
    const extension=dist(first[tip],wrist)/Math.max(.001,dist(first[base],wrist));
    return sum+clamp((extension-1.13)/.58);
  },0)/4;
  if(openness<.25)return {...previous,zoom:1,depth:1,hold:false,mode:'握拳 · 大小与层距均为 1 倍'};
  const zoom=1+.5*clamp((openness-.25)/.75);
  return {...previous,zoom,hold:false,mode:'按手掌张开程度放大，最高 1.5 倍'};
}

const root=new URL('./mediapipe/',import.meta.url);
let assets;

export function prepareHandAssets() {
  if(!assets){
    const vision=import('./mediapipe/vision_bundle.mjs').then(async ({FilesetResolver,HandLandmarker})=>{
      const fileset=await FilesetResolver.forVisionTasks(root.href.replace(/\/$/,''));
      const preload=document.createElement('link');
      preload.rel='preload';
      preload.as='fetch';
      preload.crossOrigin='anonymous';
      preload.href=fileset.wasmBinaryPath;
      document.head.append(preload);
      return {HandLandmarker,fileset};
    });
    const model=fetch(new URL('hand_landmarker.task',root)).then(response=>{
      if(!response.ok)throw Error('手势模型下载失败');
      return response.arrayBuffer();
    });
    assets=Promise.all([vision,model]).catch(error=>{
      assets=null;
      throw error;
    });
  }
  return assets;
}

export async function createHandControl(onInitialize) {
  const [{HandLandmarker,fileset},model]=await prepareHandAssets();
  onInitialize?.();
  const tracker=await HandLandmarker.createFromOptions(fileset,{
    baseOptions:{modelAssetBuffer:new Uint8Array(model),delegate:'CPU'},
    runningMode:'VIDEO',numHands:2,minHandDetectionConfidence:.45,minHandPresenceConfidence:.45,minTrackingConfidence:.5
  });
  const frame=document.createElement('canvas');
  const context=frame.getContext('2d');
  let interval=95;
  let last=0, videoTime=-1, goal=resting, stopped=false;
  return {
    update(video,now,current){
      if(!stopped&&video?.videoWidth&&video.readyState>=2&&now-last>=interval&&video.currentTime!==videoTime){
        last=now;
        videoTime=video.currentTime;
        const scale=Math.min(1,480/Math.max(video.videoWidth,video.videoHeight));
        const width=Math.round(video.videoWidth*scale);
        const height=Math.round(video.videoHeight*scale);
        if(frame.width!==width||frame.height!==height){
          frame.width=width;
          frame.height=height;
        }
        const began=performance.now();
        context.drawImage(video,0,0,width,height);
        goal=mapHands(tracker.detectForVideo(frame,now).landmarks,goal);
        interval=Math.max(95,(performance.now()-began)*3);
        if(goal.hold)goal={...goal,zoom:current.zoom,depth:current.depth};
      }
      return goal;
    },
    close(){
      if(stopped)return;
      stopped=true;
      tracker.close();
    },
  };
}
