/* PAXALLAX3.0 · interface preferences.
   A theme only swaps the primitive ramp in themes.css; nothing else in the app stores a colour. */
export const THEMES=[
  {id:'graphite',name:'石墨黑',note:'纯黑舞台，中性灰面板，白色控件',swatch:['#020202','#141414','#343434','#f5f5f5']},
  {id:'cloud',name:'云白',note:'浅色界面，适合明亮环境',swatch:['#eceae4','#ffffff','#d93818','#0d0c0b']},
  {id:'night',name:'夜航',note:'深蓝底色，琥珀色控件',swatch:['#0b0c12','#1f2431','#e5a229','#f4be59']},
]
const KEY='tf-theme',DEFAULT='graphite'
const known=id=>THEMES.some(t=>t.id===id)
export function getTheme(){
  try{const saved=localStorage.getItem(KEY);return localStorage.getItem("pax-appearance-v2")&&known(saved)?saved:DEFAULT}catch{return DEFAULT}
}
export function applyTheme(id,persist=true){
  const theme=known(id)?id:DEFAULT
  document.documentElement.dataset.theme=theme
  if(persist){try{localStorage.setItem(KEY,theme);localStorage.setItem("pax-appearance-v2","1")}catch{}}
  return theme
}
/* Start-up only applies the saved theme; nothing is written until the user picks one. */
export function initTheme(){return applyTheme(getTheme(),false)}
