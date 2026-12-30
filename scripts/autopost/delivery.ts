type Delivery = {
  reserve: () => Promise<number>;
  prepare: () => Promise<(beforeClick:()=>Promise<void>)=>Promise<string|undefined>>;
  cancel: (id:number) => Promise<void>;
};

export async function deliver({reserve,prepare,cancel}:Delivery) {
  const id=await reserve();
  let clicked=false;
  try {
    const send=await prepare();
    const postUrl=await send(async()=>{clicked=true;});
    return {id,postUrl};
  } catch(error) {
    if(!clicked) await cancel(id);
    throw error;
  }
}
