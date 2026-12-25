import { handleApi,headers } from './api.mjs';

export default {
  async fetch(request,env){
    const {pathname}=new URL(request.url);
    if(pathname.startsWith('/api/'))return handleApi(request,env.DB);
    const file=pathname==='/'?'index.html':pathname.slice(1);
    if(request.method==='GET'&&Object.hasOwn(assets,file)){
      const [type,body]=assets[file];
      return new Response(body,{headers:{...headers,'Content-Type':type+'; charset=utf-8'}});
    }
    return new Response('요청한 페이지가 없습니다.',{status:404,headers});
  }
};
