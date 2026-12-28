import { type ServerResponse } from "node:http";
import { readFile } from "node:fs/promises";

const webRoot = new URL("../../dist/web/",import.meta.url);
export const assetTypes:Record<string,string> = {
  ".html":"text/html; charset=utf-8", ".js":"text/javascript; charset=utf-8", ".css":"text/css; charset=utf-8",
  ".svg":"image/svg+xml", ".png":"image/png", ".ico":"image/x-icon", ".woff2":"font/woff2", ".json":"application/json; charset=utf-8"
};

// Serves one file of the web build by its path relative to the build root. Returns false when the file is
// absent so the caller can pick the right status code.
export async function asset(res:ServerResponse, path:string, type:string, cache:string) {
  const body=await readFile(new URL(path,webRoot)).catch(()=>null);
  if(!body) return false;
  res.writeHead(200,{"Content-Type":type,"Cache-Control":cache}).end(body);
  return true;
}
