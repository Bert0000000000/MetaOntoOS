import {createHash,randomUUID} from 'node:crypto';
import {Worker} from 'node:worker_threads';
import {DomainError} from '../ontology/domain.ts';
import type {RecognitionFile,RecognitionSelection} from '../../../frontend/packages/workbench/src/contracts/recognition.ts';
import policy from '../../../frontend/packages/workbench/src/contracts/recognition-policy.json' with {type:'json'};

export const recognitionLimits=Object.freeze({fileBytes:8*1024*1024,totalBytes:16*1024*1024,files:4,expandedBytes:32*1024*1024,archiveEntries:256,sheets:policy.sheets,cells:policy.cells,rows:10000,columns:256,text:200000,tableText:policy.tableTextCharacters,pages:100,sampleRows:20,parseTimeoutMs:20000});
let workers=0;
interface PreviewPage {page:number;pageSize:number;sheet?:string}
async function extract(bytes:Buffer,format:string,selections?:Omit<RecognitionSelection,'fileId'>[],nonEmptyPreview=false,previewPage?:PreviewPage,persistRows=false):Promise<Pick<RecognitionFile,'tables'|'blocks'|'warnings'|'availableSheets'>> {
  if(workers>=2)throw new DomainError('解析任务繁忙，请稍后重试。',429,'PARSER_BUSY',2);
  workers++;
  try{return await new Promise((resolve,reject)=>{
    const worker=new Worker(new URL('./parser-worker.mjs',import.meta.url),{workerData:{bytes,format,selections,nonEmptyPreview,previewPage,persistRows,limits:recognitionLimits},resourceLimits:{maxOldGenerationSizeMb:192,maxYoungGenerationSizeMb:32}});
    let done=false;const finish=(error:unknown,value?:any)=>{if(done)return;done=true;clearTimeout(timer);void worker.terminate();error?reject(error):resolve(value);};
    const timer=setTimeout(()=>finish(new DomainError('解析超时，请缩小文件范围。',422,'PARSE_LIMIT')),recognitionLimits.parseTimeoutMs);
    worker.once('message',message=>message.error?finish(new DomainError(message.error.message,422,message.error.code)):finish(null,message));
    worker.once('error',()=>finish(new DomainError('文件解析失败或超过内存限制。',422,'PARSE_FAILED')));
    worker.once('exit',()=>{if(!done)finish(new DomainError('文件解析中断。',422,'PARSE_FAILED'));});
  });}finally{workers--;}
}
export async function parseRecognitionFiles(input:unknown,options?:{selections?:Omit<RecognitionSelection,'fileId'>[];nonEmptyPreview?:boolean;previewPage?:PreviewPage;persistRows?:boolean}):Promise<{files:RecognitionFile[];originals:{fileId:string;bytes:Buffer}[]}> {
  if(options?.previewPage&&(!Number.isSafeInteger(options.previewPage.page)||options.previewPage.page<1||options.previewPage.page>10000||!Number.isSafeInteger(options.previewPage.pageSize)||options.previewPage.pageSize<1||options.previewPage.pageSize>100))throw new DomainError('分页参数无效。');
  if(!Array.isArray(input)||input.length<1)throw new DomainError('请选择文件。',422,'INVALID_FILE');
  if(input.length>recognitionLimits.files)throw new DomainError('每个任务最多4个文件。',413,'FILE_LIMIT');
  let size=0;
  // Validate the complete envelope before allocating decoded buffers or spawning parsers.
  for(const file of input){
    if(!file||typeof file!=='object'||Array.isArray(file)||Object.keys(file).some(k=>!['name','base64'].includes(k))||typeof file.name!=='string'||!file.name.trim()||file.name.length>240||/[\x00-\x1f/\\]/.test(file.name)||typeof file.base64!=='string')throw new DomainError('文件格式无效。',422,'INVALID_FILE');
    if(file.base64.length>Math.ceil(recognitionLimits.fileBytes/3)*4)throw new DomainError('单个文件不能超过8 MiB。',413,'FILE_LIMIT');
    if(!file.base64.length||file.base64.length%4!==0||/[^A-Za-z0-9+/=]/.test(file.base64)||file.base64.indexOf('=')>=0&&!/^[A-Za-z0-9+/]*={1,2}$/.test(file.base64))throw new DomainError('文件编码无效。',422,'INVALID_FILE');
    const decoded=file.base64.length/4*3-(file.base64.endsWith('==')?2:file.base64.endsWith('=')?1:0);
    size+=decoded;if(decoded>recognitionLimits.fileBytes||size>recognitionLimits.totalBytes)throw new DomainError('文件合计不能超过16 MiB，单文件不能超过8 MiB。',413,'FILE_LIMIT');
  }
  const files:RecognitionFile[]=[],originals:{fileId:string;bytes:Buffer}[]=[];
  for(const inputFile of input){
    const bytes=Buffer.from(inputFile.base64,'base64'),format=inputFile.name.split('.').at(-1)!.toLowerCase(),id=randomUUID();
    const file:RecognitionFile={id,name:inputFile.name,size:bytes.length,sha256:createHash('sha256').update(bytes).digest('hex'),format,status:'parsed',parser:'ooxml-fxp-5.11.2/csv-7.0.3/pdfjs-6.4.299-v1',tables:[],blocks:[],availableSheets:[],warnings:[]};
    originals.push({fileId:id,bytes});
    try {
      if(!['xlsx','csv','docx','pdf'].includes(format))throw new DomainError('支持 XLSX、CSV、DOCX 和可提取文本的 PDF。',422,'UNSUPPORTED_FORMAT');
      Object.assign(file,await extract(bytes,format,options?.selections,options?.nonEmptyPreview,options?.previewPage,options?.persistRows));
    }catch(error){
      if(error instanceof DomainError&&error.code==='PARSER_BUSY')throw error;
      const code=error instanceof DomainError?error.code:'PARSE_FAILED';
      file.status=code.startsWith('UNSUPPORTED')?'unsupported':'parse-failed';file.error={code,message:error instanceof DomainError?error.message:'无法解析文件，请检查文件内容。'};
    }
    files.push(file);
  }
  return {files,originals};
}
