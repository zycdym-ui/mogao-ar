const blackIntro=1000;
const firstHalfEnd=17100;
const roofDetailsStart=31560;
const earlySpeed=1.10;
const lateSpeed=.78;
const fasterDuration=(firstHalfEnd-blackIntro)/earlySpeed;
const slowStart=blackIntro+fasterDuration+roofDetailsStart-firstHalfEnd;

export function animationTime(elapsed) {
  if(elapsed<=blackIntro)return elapsed;
  if(elapsed<blackIntro+fasterDuration)return blackIntro+(elapsed-blackIntro)*earlySpeed;
  if(elapsed<slowStart)return firstHalfEnd+elapsed-blackIntro-fasterDuration;
  return roofDetailsStart+(elapsed-slowStart)*lateSpeed;
}
