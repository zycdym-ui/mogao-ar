const reader=document.getElementById('reader');
const picture=document.getElementById('reader-image');
const surface=document.getElementById('reader-surface');
const tabs=[...reader.querySelectorAll('[data-topic]')];
let zoom=1;
function setZoom(value){
  zoom=Math.max(1,Math.min(3.5,value));
  picture.style.width=zoom*100+'%';
  reader.querySelector('output').value=Math.round(zoom*100)+'%';
}
function choose(button){
  tabs.forEach(tab=>tab.setAttribute('aria-pressed',String(tab===button)));
  picture.alt=button.textContent+'原版展板';
  picture.src=new URL('hd/'+button.dataset.topic+'.webp?v=final-board-8',import.meta.url).href;
  surface.scrollTo(0,0);
  setZoom(1);
}
document.getElementById('read-hd').addEventListener('click',()=>{
  if(!picture.hasAttribute('src'))choose(tabs[0]);
  reader.showModal();
});
tabs.forEach(button=>button.addEventListener('click',()=>choose(button)));
reader.querySelector('[data-zoom="in"]').addEventListener('click',()=>setZoom(zoom+.5));
reader.querySelector('[data-zoom="out"]').addEventListener('click',()=>setZoom(zoom-.5));
