import {createRoot} from "react-dom/client";
import {FestivalHeader} from "../../packages/ui/FestivalHeader";
import {ActivityHost} from "../../apps/stage/ActivityHost";
import {loadEnglish,getLocale} from "../../packages/i18n/locale";
import {api} from "../../packages/ui/forms";
import {VenueParticipation,useLive} from "../../apps/web/Live";
import {Scene} from "../../apps/stage/Scene";
import {Control} from "../../apps/stage/Stage";
import "../../apps/web/style.css";
import "../../apps/web/programme.css";
import "../../apps/web/session.css";
import "../../apps/web/participation.css";
import "../../apps/web/theatre-rooms.css";
import "../../apps/web/festival.css";
import {Draw} from "./Draw";
import "./lab.css";
const path=location.pathname, en=getLocale()==="en";
let campus;
function ActivityDesk(){
 const {state,connected}=useLive();
 return <ActivityHost initialHunt={location.hash==="#hunt"?"campus":undefined} data={{...state,campusClues:campus.clues,campusPlans:campus.plans}} connected={connected}
   more={()=>location.assign("/control#monitor")}
   demo={(route,body)=>api("/lab/"+route,body)}/>;
}
function Audience(){
 return <div className="house house-live audience-focus">
   <FestivalHeader tools={<a href={en?"?lang=zh-CN":"?lang=en"}>{en?"中文":"EN"}</a>}>
     <strong className="fh-section">主持人现场节目</strong>
   </FestivalHeader>
   <main className="wrap interior"><VenueParticipation/></main>
 </div>;
}
function Projector(){
 const {state}=useLive();
 return <Scene state={state}/>;
}
async function init(){
 if(en)await loadEnglish();
 if(path==="/activities" || path==="/")campus=await api("/lab/locations",{});
 if(path==="/control")await api("/lab/operator",{});
 createRoot(document.getElementById("root")!).render(
 path==="/control"?<Control/>:path==="/stage"?<Projector/>:path==="/audience"?<Audience/>:
 path==="/activities" || path==="/"?<ActivityDesk/>:<Draw/>);
}
void init();
