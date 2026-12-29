// Bound the decoded stream too, since Content-Length can be absent or compressed.
export async function boundedJson(res){
  if(!res.ok||res.status===202||res.status===206||!res.body||Number(res.headers.get("content-length"))>16384){
    await res.body?.cancel();
    throw Error("Invalid monitor response");
  }
  const bytes=new Uint8Array(16384);
  let offset=0;
  for await(const chunk of res.body){
    if(chunk.length>bytes.length-offset)throw Error("Monitor response too large");
    bytes.set(chunk,offset);
    offset+=chunk.length;
  }
  return JSON.parse(new TextDecoder("utf-8",{fatal:true}).decode(bytes.subarray(0,offset)));
}

export async function confirmDelivery(response,key){
  const data=await boundedJson(response);
  if(!data||typeof key!=="string"||!key||data.ack!==key)
    throw Error("Missing matching acknowledgement");
}
