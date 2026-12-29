// One-shot IPC fixture only. No network or file access required at runtime.
if(!process.send)throw Error("Supervisor required");
const timer=setTimeout(()=>process.exit(2),5000);
process.once("message",decision=>{
  clearTimeout(timer);
  if(decision.remoteAllowed!==false)process.exit(2);
  process.stdout.write(JSON.stringify(decision));
  process.disconnect();
});
process.send({id:process.argv[2],rows:Number(process.argv[3])});
