import {isAbsolute,relative,resolve} from 'node:path';

const normalized = value => resolve(value).replaceAll('\\','/').replace(/\/$/,'').toLowerCase();
const contains = (parent,child) => { const path=relative(parent,child); return !path || (!path.startsWith('..')&&!isAbsolute(path)); };

export function validateDevelopmentConfig(config,checkout) {
  if(config.schemaVersion!==1||!isAbsolute(config.sourceRoot)||normalized(config.sourceRoot)!==normalized(checkout)) throw new Error('Run development commands from the canonical checkout in development.json.');
  if(!isAbsolute(config.runtimeRoot)||contains(config.sourceRoot,config.runtimeRoot)||contains(config.runtimeRoot,config.sourceRoot)) throw new Error('Runtime data must stay outside the source checkout.');
  if(config.host!=='127.0.0.1') throw new Error('Development services must use loopback.');
  if(![config.platformPort,config.apiPort].every(port=>Number.isInteger(port)&&port>=1024&&port<=65535)||config.platformPort===config.apiPort) throw new Error('Development ports must be valid and distinct.');
  if(!/^\.local\/[A-Za-z0-9_-]+$/.test(config.platformDirectory)||![config.workspaceId,config.operatorId].every(value=>typeof value==='string'&&/^[A-Za-z0-9_-]{1,100}$/.test(value))) throw new Error('Development platform directory or identity is invalid.');
  return config;
}

export function ownsDevelopmentProcess(recorded,current) {
  if(!recorded||!current||!Number.isInteger(recorded.pid)||recorded.pid!==current.pid||recorded.createdAt!==current.createdAt||!recorded.marker||typeof current.commandLine!=='string') return false;
  const args=Array.from(current.commandLine.matchAll(/"([^"]*)"|'([^']*)'|(\S+)/g),match=>match[1]??match[2]??match[3]);
  return args.some(arg=>normalized(arg)===normalized(recorded.marker));
}
