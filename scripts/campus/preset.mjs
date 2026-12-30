import {existsSync,mkdirSync,readFileSync,writeFileSync} from "node:fs";
import {createHash} from "node:crypto";
import {join} from "node:path";
import {clueDiagonal} from "../../packages/game-scoring/index.ts";
import {campusSize,campusFloors} from "../../packages/game-scoring/campus.ts";

// Install the pre-rendered WebPs once without a synthetic operator, a test
// round, or an upload to the central server. Only their hashes are served.
export async function installCampus(directory){
  mkdirSync(directory,{recursive:true,mode:0o700});
  return loadCampus((name,bytes)=>{
    if(bytes.toString("ascii",8,12)!=="WEBP")throw Error("Invalid campus image: "+name);
    const file=createHash("sha256").update(bytes).digest("hex")+".webp";
    const path=join(directory,file);
    if(!existsSync(path))writeFileSync(path,bytes,{flag:"wx",mode:0o600});
    if(!readFileSync(path).equals(bytes))throw Error("Campus media mismatch: "+name);
    return "/media/"+file;
  });
}

// Imported on the host only. The venue serves anonymous content hashes and
// publishes the selected floor and camera coordinates only after the reveal.
export async function loadCampus(upload){
  const files=new URL("./renders/",import.meta.url);
  const targets=JSON.parse(readFileSync(new URL("targets.json",files),"utf8"));
  const maxDistance=clueDiagonal(campusFloors.map(f=>targets[f]),campusSize.width,campusSize.height);
  const plans={},views={},clues={};
  for(const level of campusFloors){
    const send=kind=>upload(level+" · "+kind,readFileSync(new URL(kind+"-"+level+".webp",files)),"Indie Quest LTD");
    plans[level]=await send("plan");
    views[level]=await send("view");
    clues[level]=await send("pano");
  }
  return function round(floor,lang){
    if(!campusFloors.includes(floor))throw Error("Unknown campus floor");
    return {mode:"geo",title:lang==="en"?"Where was this taken?":"照片拍摄于哪里？",image:clues[floor],plans,views,
      panorama:true,maxDistance,floor,...targets[floor],...campusSize};
  };
}
