// Run from the render directory. Keep the camera key server-side.
import { readFileSync, mkdirSync, writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import sharp from "sharp";
import { campusFloors, campusSize } from "../../packages/game-scoring/campus.ts";
const to = fileURLToPath(new URL("./renders/",import.meta.url));
mkdirSync(to, {recursive:true});
const cameras=JSON.parse(readFileSync("cameras.json","utf8"));
const targets={};
for(const floor of campusFloors){
  const [east,north]=cameras[floor];
  targets[floor]={x:.5+east/campusSize.width,y:.5-north/campusSize.height};
  for(const kind of ["pano","plan","view"]){
    const file=kind+"-"+floor;
    // All output is re-encoded by the venue's normal media ingestion.
    let image=sharp(file+".png").rotate();
    if(kind==="pano"){
      // Wrap the strip so each round starts facing a recognizable landmark.
      const heading={"B1":.11,"1F":.26,"2F":.722,"3F":.79,"4F":.50,"5F":.246}[floor];
      const {width,height}=await image.metadata();
      const left=Math.round(width*((heading+.5)%1));
      if(left){
        const part=(x,w)=>image.clone().extract({left:x,top:0,width:w,height}).png().toBuffer();
        image=sharp({create:{width,height,channels:3,background:"black"}}).composite([
          {input:await part(left,width-left),left:0,top:0},
          {input:await part(0,left),left:width-left,top:0}
        ]);
        image=sharp(await image.png().toBuffer());
      }
      image.modulate({brightness:floor==="5F"?1.54:floor==="4F"?1.32:1.06});
    }
    await image.webp({quality:94,effort:5}).toFile(to+file+".webp");
  }
}
writeFileSync(to+"targets.json",JSON.stringify(targets,null,2)+"\n");
