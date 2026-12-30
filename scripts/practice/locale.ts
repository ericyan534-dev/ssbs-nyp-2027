// This page never writes language preferences to the event site.
let english = location.hash==="#en" || (location.hash!=="#zh" && !navigator.language.startsWith("zh"));
export function getLocale(){return english ? "en":"zh-CN"}
export function switchLanguage(){
  english=!english;
  history.replaceState(null,"",english?"#en":"#zh");
}
const labels:Record<string,string>={
  "缩小":"Zoom out","放大":"Zoom in",
  "点按地图放置标记。按回车键居中放置，用方向键微调。":"Place a pin on the map. Press Enter to start in the centre. Adjust with the arrow keys.",
  "标记位置 {x}% × {y}%":"Pin position {x}% × {y}%"
};
export function t(label:string,args:Record<string,number>={}){
  const text=english ? labels[label] || label : label;
  return text.replace(/\{(\w+)\}/g,(_,k)=>String(args[k]));
}
