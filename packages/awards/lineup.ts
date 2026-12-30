export const top = [
  {rank:["Grand prize","特等奖"], name:["iPad Air","iPad Air"], file:"ipad-air.jpg", width:1521, height:926},
  {rank:["First prize","一等奖"], name:["Sony WH-1000XM6","索尼 WH-1000XM6"], file:"sony-headphones.jpg", width:739, height:1050},
  {rank:["Second prize","二等奖"], name:["Meta Quest 3S","Meta Quest 3S"], file:"quest-3s.jpg", width:1200, height:626},
  {rank:["Third prize","三等奖"], name:["Polaroid Now+ Gen 3","宝丽来 Now+ Gen 3"], file:"polaroid.jpg", width:1411, height:1393},
];
export const special = [
  {name:["LEGO Speed Champions McLaren W1","乐高超级赛车系列 迈凯伦 W1"],file:"mclaren.png"},
  {name:["MG Hi-ν Gundam model","MG Hi-ν 高达模型"],file:"gundam.jpg"},
  {name:["Kodak Charmera mini camera","柯达 Charmera 迷你相机"],file:"charmera.jpg"},
  {name:["LAMY fountain pen gift set","LAMY 凌美钢笔礼盒"],file:"lamy.png"},
  {name:["CHERRY mechanical keyboard","CHERRY 机械键盘"],file:"cherry.png"},
  {name:["Logitech MX Master 3S wireless mouse","罗技 MX Master 3S 无线鼠标"],file:"mx-master.jpg"},
];

// Public order doubles as the committed assignment and presentation order.
export const breakAfter = special.length;
export const programme = [
  ...special.map(prize => ({...prize, tier:"SPECIAL", rank:["Special Award", "特别奖"]})),
  ...top.map((prize,i) => ({...prize, tier:["TOP","FIRST","SECOND","THIRD"][i]})).reverse(),
];
export const awardSlots = programme.map((p, i) => ({
  id:"nyp27-"+p.file.split(".")[0], seq:i+1, tier:p.tier, mode:"LIVE",
  title:p.name[0],
}));
export function isProgramme(slots: typeof awardSlots) {
  return slots?.length === awardSlots.length && awardSlots.every((s,i) => {
    const slot=slots[i];
    return slot?.id===s.id && slot.seq===s.seq && slot.tier===s.tier &&
      slot.mode===s.mode && slot.title===s.title;
  });
}
