import {sample} from "./entry41.mjs";
// Route-only control. No credentials or business requests.
export async function validateEntry(send=fetch,wait=ms=>new Promise(r=>setTimeout(r,ms)),interval=1000){
  await wait(60000);
  const results=[];
  for(const [rounds,width] of [[3,9],[60,6],[60,6],[60,6]]){
    const result=await sample(send,rounds,interval,width);
    results.push(result);
    if(result.n!==rounds*width||result.errors.length)return {ok:false,results};
    if(interval&&results.length<4)await wait(interval);
  }
  return {ok:true,results};
}
if(import.meta.main){
  const result=await validateEntry();
  console.log(JSON.stringify(result));
  if(!result.ok)process.exitCode=1;
}
