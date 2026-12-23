import {readFileSync} from 'node:fs';

const manifest=JSON.parse(readFileSync(new URL('../../package.json',import.meta.url),'utf8'));
export const pinnedDshVersion=manifest.dependencies['@deepseek-ai/dsh'];

/**
 * DSH 0.3 moved the owner's model catalog from the session controller to the
 * settings controller. Keep acceptance scripts tied to the runtime they run.
 */
export function modelCatalogRpcFor(version) {
 if(typeof version!=='string')throw new TypeError('DSH version must be a string');
 const match=/^(\d+)\.(\d+)\./.exec(version.trim());
 if(!match)throw new TypeError('Invalid DSH version: '+version);
 const major=Number(match[1]),minor=Number(match[2]);
 return major>0||minor>=3?'models/catalog':'session/modelCatalog';
}

export const MODEL_CATALOG_RPC=modelCatalogRpcFor(pinnedDshVersion);
