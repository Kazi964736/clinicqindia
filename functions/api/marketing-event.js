const HOSTS=new Set(["clinicqindia.com","www.clinicqindia.com"]);
const EVENTS=new Set(["demo_click","whatsapp_form_start","whatsapp_direct_click","phone_click"]);
const DISTRICTS=new Set(["none","murshidabad","nadia","birbhum","other"]);
const SOURCES=new Set(["facebook","instagram","google","linkedin","direct","other","test"]);
const headers={"Cache-Control":"no-store","Content-Type":"text/plain; charset=utf-8"};
const reply=(status)=>new Response(null,{status,headers});
async function readSmallJson(request){
  if(!request.body)return null;
  const reader=request.body.getReader(),decoder=new TextDecoder();
  let text="",size=0;
  try{
    while(true){
      const {done,value}=await reader.read();
      if(done)break;
      size+=value.byteLength;
      if(size>512){await reader.cancel();return null;}
      text+=decoder.decode(value,{stream:true});
    }
    text+=decoder.decode();
    return JSON.parse(text);
  }catch{return null;}
}
export async function onRequest({request,env}){
  const url=new URL(request.url);
  if(request.method!=="POST")return reply(405);
  if(!HOSTS.has(url.hostname)||request.headers.get("Origin")!==url.origin)return reply(403);
  if((request.headers.get("Content-Type")||"").split(";")[0]!=="application/json")return reply(415);
  const body=await readSmallJson(request);
  if(!body||Array.isArray(body)||typeof body!=="object")return reply(400);
  if(Object.keys(body).sort().join(",")!=="district,event,source")return reply(400);
  const {event,district,source}=body;
  if(!EVENTS.has(event)||!DISTRICTS.has(district)||!SOURCES.has(source))return reply(400);
  if(event==="whatsapp_form_start"?district==="none":district!=="none")return reply(400);
  if(!env.CLINICQ_MARKETING_EVENTS)return reply(503);
  try{
    env.CLINICQ_MARKETING_EVENTS.writeDataPoint({indexes:["clinicq-marketing"],blobs:[event,district,source],doubles:[1]});
    return reply(204);
  }catch{return reply(503);}
}
