/** Server-only transport. No automatic invocation or embedded worker credential. */
import type { FilmRunQueuePort,FilmRunRecord,FilmTransition } from "../src/app/services/production/execution/durableFilmRunHost";
export function createFilmRunQueueTransport(origin:string,workerToken:string,fetcher:typeof fetch=fetch):FilmRunQueuePort {
 let site:URL;try{site=new URL(origin)}catch{throw Error("Invalid film queue origin.")}
 if(site.protocol!=="https:"||site.username||site.password||site.pathname!=="/"||site.search||site.hash||site.port&&site.port!=="443")
  throw Error("Film queue requires a fixed HTTPS app origin.");
 if(workerToken.length<32||/\s/.test(workerToken))throw Error("Film worker credential unavailable.");
 async function request(action:string,params:Record<string,unknown>={}):Promise<FilmRunRecord|null>{
  let response:Response;
  try{response=await fetcher(site.origin+"/api/runtime/execute",{method:"POST",redirect:"error",cache:"no-store",
    headers:{Authorization:"Bearer "+workerToken,"Content-Type":"application/json"},body:JSON.stringify({action,...params}),signal:AbortSignal.timeout(15_000)});}
  catch{throw Error("Film queue request outcome unavailable. Do not repeat a leased action blindly.")}
  if(!response.ok)throw Error("Film queue refused worker action ("+response.status+").");
  let result:any;try{result=await response.json()}catch{throw Error("Film queue response unavailable.")}
  if(!result||!Object.prototype.hasOwnProperty.call(result,"run"))throw Error("Film queue response invalid.");
  return result.run;
 }
 return {
  claim:()=>request("film_run_worker_claim"),
  async update(run:FilmRunRecord,transition:FilmTransition,checkpointEventId?:string){
   if(!run.leaseId)throw Error("Film run has no active lease.");
   const row=await request("film_run_worker_"+transition,{jobId:run.id,leaseId:run.leaseId,checkpointEventId});
   if(!row)throw Error("Film lease response unavailable.");
   return row;
  }
 };
}
