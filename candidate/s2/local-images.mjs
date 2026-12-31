// Node-only Miniflare binding. Never send evidence to a remote service.
import sharp from "sharp";
export async function decodeImage(request){
  try{
    const bytes=Buffer.from(await request.arrayBuffer());
    if(!bytes.length||bytes.length>5242880)return new Response(null,{status:413});
    const image=sharp(bytes,{limitInputPixels:16000000,failOn:"warning",animated:false});
    const meta=await image.metadata();
    if(!["jpeg","png","webp"].includes(meta.format)||meta.width>8192||meta.height>8192||
      (meta.pages??1)!==1||meta.format==="png"&&bytes.includes(Buffer.from("acTL"))||
      meta.format==="png"&&bytes.subarray(-8).toString("hex")!=="49454e44ae426082"||
      meta.format==="jpeg"&&bytes.readUInt16BE(bytes.length-2)!==0xffd9||
      meta.format==="webp"&&bytes.readUInt32LE(4)!==bytes.length-8)return new Response(null,{status:422});
    await image.timeout({seconds:4}).raw().toBuffer();
    return new Response(null,{status:204});
  }catch{return new Response(null,{status:422});}
}
