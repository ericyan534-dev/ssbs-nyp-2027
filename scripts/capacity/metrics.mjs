import assert from "node:assert/strict";
export const count=Number(process.env.REHEARSAL_USERS||300);
assert(Number.isSafeInteger(count)&&count>0&&count<=600);
export function summary(operation,ms){
  ms.sort((a,b)=>a-b);
  const pct=p=>Math.ceil(ms[Math.ceil(ms.length*p)-1]);
  console.log(JSON.stringify({operation,n:ms.length,p50:pct(.5),p95:pct(.95),p99:pct(.99),max:pct(1)}));
}
export async function wave(label,task,n=count){
  const results=await Promise.allSettled(Array.from({length:n},async(_,i)=>{
    const start=performance.now();
    await task(i);return performance.now()-start;
  }));
  const errors=results.filter(v=>v.status==="rejected");
  if(errors.length){
    console.error(label,errors.length,"failed out of",n);throw errors[0].reason;
  }
  summary(label,results.map(v=>v.value));
}
