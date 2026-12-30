// Interactive game schematic traced from the supplied classroom plan. Coordinates
// are relative to this graphic, not a surveyed building or an evacuation guide.
const box = (x,y,w,h,label="",fill="#fffcf0") => `<rect x="${x}" y="${y}" width="${w}" height="${h}" fill="${fill}" stroke="#304840" stroke-width="3"/>` +
  (label ? `<text x="${x+w/2}" y="${y+h/2+10}" font-size="28" fill="#18352d">${label}</text>`:"");
function stairs(x,y,w,h) {
  return box(x,y,w,h,"","#d9ddc9")+Array.from({length:7},(_,i)=>`<line x1="${x+9}" x2="${x+w-9}" y1="${y+10+i*(h-20)/6}" y2="${y+10+i*(h-20)/6}" stroke="#52665a" stroke-width="2"/>`).join("");
}
function row(start,y,list) {
  return list.map(([w,l])=>{const part=l==="s"?stairs(start,y,w,110):box(start,y,w,110,l,l==="WC"?"#c6dcd2":undefined);start+=w;return part}).join("");
}
export const plan = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1320 780" width="1980" height="1170">
<rect width="1320" height="780" fill="#f1ead4"/>
<g font-family="Arial" font-weight="bold" text-anchor="middle">
<path d="M38 130 H1282 V190 H752 V564 H1282 V668 H38 V564 H568 V190 H38Z" fill="#d8c9a5" stroke="#304840" stroke-width="3"/>
${row(38,28,[[60,"WC"],[120,324],[120,323],[64,322],[62,321],[56,"s"],[72,320],[122,319],[70,318],[54,"s"],[110,317],[62,316],[60,315],[60,314],[64,313],[66,312],[62,"WC"]])}
${stairs(38,190,122,54)}${stairs(1160,190,122,54)}
${[311,310,309].map((n,i)=>box(601,190+122*i,118,122,n)).join("")}
${row(38,556,[[48,"s"],[66,"WC"],[122,308],[120,307],[122,306],[54,"s"]])}
${row(790,556,[[54,"s"],[112,303],[112,302],[106,301],[60,"WC"],[48,"s"]])}
${box(534,668,126,73,305)}${box(660,668,126,73,304)}
<text x="300" y="405" font-size="92" fill="#536e5c">3F</text>
<text x="1010" y="390" font-size="31" fill="#536e5c">SSBS</text>
<text x="1010" y="428" font-size="24" fill="#536e5c">Main building</text>
</g></svg>`;
export const clue = `<svg xmlns="http://www.w3.org/2000/svg" width="1000" height="246" viewBox="0 0 1000 246">
<rect width="1000" height="246" fill="#193831"/>
<path d="M22 22H978V224H22Z M32 32H968V214H32Z M426 52V194" stroke="#ddbb72" fill="none" stroke-width="3"/>
<g font-family="serif" fill="#fce7af" text-anchor="middle"><text x="220" y="172" font-size="145">319</text><text x="693" y="161" font-size="116">G9 · 1</text></g></svg>`;
export const target={x:653/1320,y:83/780};
