import {readConfig} from '../src/config.ts';
import {OntologyRepository} from '../src/ontology/repository.ts';
const config=await readConfig();
if(process.argv.length!==4||process.argv[2]!=='--workspace'||process.argv[3]!==config.workspaceId)throw Error('Pass --workspace with the exact configured workspace ID.');
const repository=new OntologyRepository(config);
try{const result=await repository.materializeLocalData();console.log(JSON.stringify({workspaceId:config.workspaceId,...result}));}finally{await repository.close();}
