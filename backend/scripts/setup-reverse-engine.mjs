import {spawnSync} from 'node:child_process';
import {fileURLToPath} from 'node:url';
const root=fileURLToPath(new URL('../../',import.meta.url));
const python=process.env.METAONTOOS_ENGINE_PYTHON||(process.platform==='win32'?'python':'python3');
const version=spawnSync(python,['-c','import sys; sys.exit(0 if sys.version_info >= (3,11) else 1)'],{stdio:'inherit',windowsHide:true});
if(version.error||version.status!==0){console.error('Python 3.11+ is required; set METAONTOOS_ENGINE_PYTHON to its executable path.');process.exit(1);}
// Install only into this checkout. No system or other project's packages are changed.
const install=spawnSync(python,['-m','pip','install','--upgrade','--target',root+'/.local/engine-python-deps','-r',root+'/engines/reverse-ontology/requirements.txt'],{stdio:'inherit',windowsHide:true});
if(install.error){console.error('Python 3.11+ is required; set METAONTOOS_ENGINE_PYTHON to its executable path.');process.exit(1);}
process.exit(install.status??1);
