import {frontend,server} from "../../apps/api/runtime.ts";
import {resolve} from "node:path";
const app=server("http://127.0.0.1:4542","http://127.0.0.1:4542","http://127.0.0.1:4542",false);
frontend(app,resolve(process.argv[2],"practice"));
console.log(await app.listen({host:"127.0.0.1",port:4542}));
