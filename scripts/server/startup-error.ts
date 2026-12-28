import { type Server } from "node:http";

export function handleStartupError(server:Server,address:string,port:number) {
  server.once("error",async (error:NodeJS.ErrnoException)=>{
    if(error.code==="EADDRINUSE"){
      const controller=new AbortController();
      const timer=setTimeout(()=>controller.abort(),3000);
      try{
        const response=await fetch(address+"/events",{signal:controller.signal});
        if(response.ok&&response.headers.get("content-type")?.startsWith("text/event-stream")){
          const reader=response.body!.getReader();
          const decoder=new TextDecoder();
          let data="";
          while(!data.includes("\n\n")){
            const {value,done}=await reader.read();
            if(done) break;
            data+=decoder.decode(value,{stream:true});
          }
          const event=JSON.parse(data.split("\n\n")[0].slice(6));
          if(typeof event.online==="boolean"&&typeof event.lastRead==="number"&&"latest" in event){
            console.log("Панель уже запущена. Обновите страницу "+address);
            return;
          }
        }
      }catch{
        // A different service may own the port.
      }finally{
        clearTimeout(timer);
        controller.abort();
      }
      console.error("Порт "+port+" занят. Проверьте, какая программа его использует.");
    }else console.error("Ошибка запуска панели",error.code);
    process.exitCode=1;
  });
}
