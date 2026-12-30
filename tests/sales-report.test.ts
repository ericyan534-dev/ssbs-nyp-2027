import test from "node:test";
import assert from "node:assert/strict";
import {randomUUID} from "node:crypto";
import {database,rows} from "../apps/api/db.ts";
import {createApp} from "../apps/api/app.ts";
import {hash,token} from "../apps/api/auth.ts";

test("sales amounts exclude disabled tickets and reconcile to the localized CSV without changing any ticket numbers",async()=>{
  const db=await database(process.env.SALES_TEST_DATABASE);
  const {app}=await createApp({db,env:{},venueFile:":memory:"});
  try{
    async function user(role:string){
      const id=randomUUID(),raw=token(),realm=role==="student"?"student":"staff";
      await db.query("INSERT INTO people(id,username,realm,role,password_hash) VALUES($1,$2,$3,$4,'unused')",[id,id,realm,role]);
      await db.query("INSERT INTO sessions VALUES($1,$2,$3,$4)",[hash(raw),id,Date.now()+3600000,Date.now()]);
      return {id,headers:{cookie:"nyp_"+realm+"="+raw}};
    }
    const admin=await user("admin"),finance=await user("finance"),operator=await user("operator"),buyer=await user("student");
    const read=(path:string,who=admin)=>app.inject({url:"/api/v1/admin/"+path,headers:who.headers});
    const sales="export/sales?lang=en";
    const stamp=Date.UTC(2026,11,10,18);
    async function order(id:string,fen:number,quantity:number,active:number,status="ENTRIES_ISSUED",paid=true){
      await db.query("INSERT INTO orders(id,user_id,request_key,package_id,package_name,quantity,fen,entries,profile,provider,status,created,paid) VALUES($1,$2,$1,'p','Evening pack',1,$3,$4,$5,$6,$7,$8,$9)",[id,buyer.id,fen,quantity,JSON.stringify({realName:'=Test, "Guest"',className:"Office"}),paid?"jinshuju":"complimentary",status,stamp,paid?stamp:null]);
      if(status!=="AWAITING_PAYMENT")await db.query("INSERT INTO entries(order_id,user_id,eligible) SELECT $1,$2,n<=$4 FROM generate_series(1,$3::int) n",[id,buyer.id,quantity,active]);
      if(paid)await db.query("INSERT INTO payments(provider,txn,order_id,fen,wallet) VALUES('jinshuju',$1,$1,$2,'wechat')",[id,fen]);
    }
    const empty=await read(sales);
    assert.equal(empty.statusCode,200);assert.equal(empty.body.split("\r\n").length,1);
    await order("all-active",3990,5,5);
    await order("partial",1995,2,1);
    await order("all-disabled",88800,145,0);
    await order("pending",990,1,0,"AWAITING_PAYMENT",false);
    await order("refunded",990,1,0,"REFUNDED");
    await order("legacy-complimentary",52000,80,80,"ENTRIES_ISSUED",false);
    await order("admin-grant",0,5,5,"ENTRIES_ISSUED",false);
    const numbers=()=>rows(db,"SELECT id,order_id,eligible FROM entries ORDER BY id");
    const before=await numbers();
    const expected=3990+998+52000;
    assert.equal(Number((await read("overview")).json().income_fen),expected);
    const report=(await read("analytics")).json();
    assert.equal(Number(report.sales.income_fen),expected);
    assert.equal(Number(report.sales_by_hour[0].income_fen),expected);
    assert.equal(Number(report.packages[0].net_fen),4988);
    assert.equal(report.metrics.find((m:any)=>m.key==="net_income").value,expected/100);
    assert.equal(report.metrics.find((m:any)=>m.key==="income_2026-12-10").value,expected/100);
    const download=await read(sales,finance);assert.equal(download.statusCode,200);
    assert.match(download.headers["content-disposition"] as string,/attachment; filename="sales.csv"/);
    assert.equal(download.body.charCodeAt(0),0xfeff);
    const lines=download.body.split("\r\n");assert.equal(lines.length,6);
    assert.match(lines[0],/Disabled tickets","Sales \(CNY\)/);
    assert.equal(lines.slice(1).reduce((n,line)=>n+Math.round(Number(line.match(/,"([0-9.]+)"$/)![1])*100),0),expected);
    const partial=lines.find(l=>l.startsWith('"partial"'))!;
    assert.ok(partial.includes('"2026-12-11 02:00:00"'));assert.ok(partial.includes('"\'=Test, ""Guest"""'));assert.match(partial,/"wechat","2","1","1","9\.98"$/);
    assert.match(lines.find(l=>l.startsWith('"all-disabled"'))!,/"145","0","145","0\.00"$/);
    assert.doesNotMatch(download.body,/pending|refunded/);assert.match((await read("export/sales")).body,/销售金额（元）/);
    assert.equal((await read(sales,operator)).statusCode,403);assert.equal((await read(sales,buyer)).statusCode,401);
    await db.query("UPDATE sessions SET authenticated=$1 WHERE user_id=$2",[Date.now()-360000,finance.id]);
    assert.equal((await read(sales,finance)).statusCode,403);
    assert.deepEqual(await numbers(),before);
    await db.query("UPDATE entries SET eligible=false WHERE order_id='partial'");
    assert.equal(Number((await read("overview")).json().income_fen),expected-998);
    assert.match((await read(sales)).body,/"2","0","2","0\.00"/);
  }finally{await app.close()}
});
