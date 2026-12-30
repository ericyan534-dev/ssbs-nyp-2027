import type {Store} from "./db.ts";

// Wake only the private streams of the buyers affected by a committed batch.
// Reconnects and the existing heartbeat read the same durable release state.
type Refresh=()=>void;
const streams=new WeakMap<Store,Map<string,Set<Refresh>>>();
export function listenForWins(db:Store,id:string,refresh:Refresh){
  const buyers=streams.get(db)??new Map<string,Set<Refresh>>();
  streams.set(db,buyers);
  const active=buyers.get(id)??new Set<Refresh>();
  buyers.set(id,active);active.add(refresh);
  return ()=>{active.delete(refresh);if(!active.size)buyers.delete(id)};
}
export function wakeWinners(db:Store,ids:Set<string>){
  for(const id of ids)for(const refresh of streams.get(db)?.get(id)??[])refresh();
}
