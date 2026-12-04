// Dedicated QA deployment. Cannot enter real-document mode through dashboard variables.
import worker,{ShareVault as BaseVault} from "./adapter.mjs";
const safe=env=>({...env,SHARE_MODE:"synthetic"});
export class ShareVault extends BaseVault{
 constructor(state,env){super(state,safe(env));}
}
export default {fetch(req,env){return worker.fetch(req,safe(env));}};
