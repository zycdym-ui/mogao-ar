const blackIntro=1000;
const firstHalfEnd=17100;
const roofDetailsStart=31560;
const earlySpeed=1.38;
const middleSpeed=1.2;
const lateSpeed=.92;
const fasterDuration=(firstHalfEnd-blackIntro)/earlySpeed;
const slowStart=blackIntro+fasterDuration+(roofDetailsStart-firstHalfEnd)/middleSpeed;

export function animationTime(elapsed) {
  if(elapsed<=blackIntro)return elapsed;
  if(elapsed<blackIntro+fasterDuration)return blackIntro+(elapsed-blackIntro)*earlySpeed;
  if(elapsed<slowStart)return firstHalfEnd+(elapsed-blackIntro-fasterDuration)*middleSpeed;
  return roofDetailsStart+(elapsed-slowStart)*lateSpeed;
}
