import sharp from 'sharp'
import fs from 'node:fs'
import path from 'node:path'
const svg='<svg xmlns="http://www.w3.org/2000/svg" width="480" height="320"><rect width="480" height="320" fill="#172825"/><path d="M240 60L340 160 240 260 140 160Z M240 84L316 160 240 236 164 160Z" fill="none" stroke="#dec490" stroke-width="6"/></svg>'
for(const file of JSON.parse(fs.readFileSync("audit/media.json"))){
 fs.mkdirSync(path.dirname(file),{recursive:true})
 if(file.endsWith('.svg'))fs.writeFileSync(file,svg)
 else await sharp(Buffer.from(svg)).toFile(file)
}
