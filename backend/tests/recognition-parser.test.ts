import {test} from 'node:test';
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {zipSync,strToU8} from 'fflate';
import {parseRecognitionFiles} from '../src/recognition/parser.ts';

export const upload=(name:string,data:string|Uint8Array)=>({name,base64:Buffer.from(data).toString('base64')});
export function xlsx(sheetXml='<row r="1"><c r="A1" t="inlineStr"><is><t>设备</t></is></c><c r="B1" t="inlineStr"><is><t>数量</t></is></c></row><row r="2"><c r="A2" t="inlineStr"><is><t>泵</t></is></c><c r="B2"><v>2</v></c></row>', options:{styles?:string;workbookPr?:string}={}) {
  const workbookPr=options.workbookPr?`<workbookPr ${options.workbookPr}/>`:'';
  const parts:Record<string,string>={
    '[Content_Types].xml':'<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/></Types>',
    'xl/workbook.xml':`<workbook xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships">${workbookPr}<sheets><sheet name="设备表" sheetId="1" r:id="rId1"/></sheets></workbook>`,
    'xl/_rels/workbook.xml.rels':'<Relationships><Relationship Id="rId1" Target="worksheets/sheet1.xml"/></Relationships>',
    'xl/worksheets/sheet1.xml':`<worksheet><sheetData>${sheetXml}</sheetData></worksheet>`
  };
  if(options.styles)parts['xl/styles.xml']=options.styles;
  return zipSync(Object.fromEntries(Object.entries(parts).map(([name,value])=>[name,strToU8(value)])));
}
export function docx(text='客户负责设备') {return zipSync({'[Content_Types].xml':strToU8('<Types/>'),'word/document.xml':strToU8(`<w:document xmlns:w="w"><w:body><w:p><w:r><w:t>${text}</w:t></w:r></w:p><w:tbl><w:tr><w:tc><w:p><w:r><w:t>设备编码</w:t></w:r></w:p></w:tc></w:tr></w:tbl></w:body></w:document>`)});}
export function pdf(text='Customer owns equipment') {
  const objects=['<< /Type /Catalog /Pages 2 0 R >>','<< /Type /Pages /Kids [3 0 R] /Count 1 >>','<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Resources << /Font << /F1 4 0 R >> >> /Contents 5 0 R >>','<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>',`<< /Length ${Buffer.byteLength(`BT /F1 12 Tf 50 700 Td (${text}) Tj ET`)} >>\nstream\nBT /F1 12 Tf 50 700 Td (${text}) Tj ET\nendstream`];
  let out='%PDF-1.4\n';const offsets=[0];for(let i=0;i<objects.length;i++){offsets.push(Buffer.byteLength(out));out+=`${i+1} 0 obj\n${objects[i]}\nendobj\n`;}
  const start=Buffer.byteLength(out);out+=`xref\n0 6\n0000000000 65535 f \n${offsets.slice(1).map(n=>String(n).padStart(10,'0')+' 00000 n \n').join('')}trailer\n<< /Size 6 /Root 1 0 R >>\nstartxref\n${start}\n%%EOF`;return Buffer.from(out);
}
test('XLSX extraction retains original bytes, sheet and cell coordinates, full statistics and bounded samples',async()=>{
  const bytes=xlsx();const result=await parseRecognitionFiles([upload('设备.xlsx',bytes)]),file=result.files[0];
  assert.equal(file.status,'parsed');assert.deepEqual(result.originals[0].bytes,Buffer.from(bytes));assert.equal(file.sha256,createHash('sha256').update(bytes).digest('hex'));
  assert.equal(file.tables[0].sheet,'设备表');assert.deepEqual(file.tables[0].rows,[{row:1,values:['设备','数量']},{row:2,values:['泵','2']}]);assert.equal(file.tables[0].columns[1].types.number,1);
  const csv='id,label\n'+Array.from({length:35},(_,i)=>`${i},a`).join('\n');const table=(await parseRecognitionFiles([upload('a.csv',csv)])).files[0].tables[0];
  assert.equal(table.rowCount,36);assert.equal(table.sampledRows,20);assert.equal(table.columns[0].nonEmpty,35);assert.equal(table.columns[0].distinct,35);assert.ok(table.rows.length<table.rowCount);
});

test('XLSX date cells follow their number-format style and the 1900/1904 date systems',async()=>{
  const styles='<styleSheet><numFmts><numFmt numFmtId="164" formatCode="yyyy&quot;年&quot;m&quot;月&quot;d&quot;日&quot;"/></numFmts><cellXfs><xf numFmtId="0"/><xf numFmtId="14"/><xf numFmtId="164"/><xf numFmtId="22"/><xf numFmtId="20"/></cellXfs></styleSheet>';
  const sheet='<row r="1"><c r="A1" t="inlineStr"><is><t>交付日期</t></is></c><c r="B1" t="inlineStr"><is><t>自定义</t></is></c><c r="C1" t="inlineStr"><is><t>时刻</t></is></c><c r="D1" t="inlineStr"><is><t>数量</t></is></c><c r="E1" t="inlineStr"><is><t>班次时刻</t></is></c></row><row r="2"><c r="A2" s="1"><v>46037</v></c><c r="B2" s="2"><v>46037</v></c><c r="C2" s="3"><v>46037.5</v></c><c r="D2"><v>46037</v></c><c r="E2" s="4"><v>0.5</v></c></row>';
  const file=(await parseRecognitionFiles([upload('dates.xlsx',xlsx(sheet,{styles}))])).files[0];
  assert.equal(file.status,'parsed',file.error?.message??'');
  assert.deepEqual(file.tables[0].rows[1].values,['2026-01-15','2026-01-15','2026-01-15T12:00:00','46037','12:00:00']);
  const alt=(await parseRecognitionFiles([upload('dates1904.xlsx',xlsx(sheet,{styles,workbookPr:'date1904="1"'}))])).files[0];
  assert.equal(alt.status,'parsed',alt.error?.message??'');
  assert.deepEqual(alt.tables[0].rows[1].values,['2030-01-16','2030-01-16','2030-01-16T12:00:00','46037','12:00:00']);
  assert.equal(alt.tables[0].columns[3].types.number,1);
});

function manySheets(count:number){
 const parts:Record<string,string>={'xl/workbook.xml':'<workbook xmlns:r="r"><sheets>'+Array.from({length:count},(_,i)=>'<sheet name="业务表'+(i+1)+'" sheetId="'+(i+1)+'" r:id="r'+(i+1)+'"/>').join('')+'</sheets></workbook>','xl/_rels/workbook.xml.rels':'<Relationships>'+Array.from({length:count},(_,i)=>'<Relationship Id="r'+(i+1)+'" Target="worksheets/sheet'+(i+1)+'.xml"/>').join('')+'</Relationships>'};
 for(let i=1;i<=count;i++)parts['xl/worksheets/sheet'+i+'.xml']='<worksheet><sheetData><row r="1"><c r="A1" t="inlineStr"><is><t>编码</t></is></c></row><row r="2"><c r="A2" t="inlineStr"><is><t>业务-'+i+'</t></is></c></row></sheetData></worksheet>';
 return zipSync(Object.fromEntries(Object.entries(parts).map(([name,value])=>[name,strToU8(value)])));
}
test('25-sheet business workbook retains every sheet and its original coordinates',async()=>{
 const bytes=manySheets(25),file=(await parseRecognitionFiles([upload('生产齐套.xlsx',bytes)])).files[0];
 assert.equal(file.status,'parsed',file.error?.message??'');assert.equal(file.availableSheets.length,25);assert.equal(file.tables.length,25);
 assert.equal(file.tables[24].sheet,'业务表25');assert.deepEqual(file.tables[24].rows[1],{row:2,values:['业务-25']});
});
test('large business tables exceed 100000 cells while keeping complete statistics and bounded samples',async()=>{
 const csv=[Array.from({length:12},(_,i)=>'列'+i).join(','),...Array.from({length:9999},(_,r)=>Array(12).fill('记录'+r).join(','))].join('\n');
 const file=(await parseRecognitionFiles([upload('MRP.csv',csv)])).files[0];
 assert.equal(file.status,'parsed',file.error?.message??'');assert.equal(file.tables[0].rowCount,10000);assert.equal(file.tables[0].sampledRows,20);assert.equal(file.tables[0].columns[11].nonEmpty,9999);assert.equal(file.tables[0].columns[11].distinct,9999);
});
test('larger workbook support still rejects excessive worksheets and cell counts',async()=>{
 const sheets=(await parseRecognitionFiles([upload('excessive.xlsx',manySheets(65))])).files[0];assert.equal(sheets.error?.code,'PARSE_LIMIT');
 const csv=Array.from({length:10000},()=>Array(26).fill('x').join(',')).join('\n');
 assert.equal((await parseRecognitionFiles([upload('excessive.csv',csv)])).files[0].error?.code,'PARSE_LIMIT');
});
test('CSV handles quoted UTF-8 BOM, embedded newlines and missing cells without executing formulas',async()=>{
  const {files}=await parseRecognitionFiles([upload('a.csv','\uFEFF客户,备注,数量\r\n甲,"a,b\n第二行",0\r\n乙,,=1+1')]);
  assert.equal(files[0].status,'parsed');assert.deepEqual(files[0].tables[0].rows[1],{row:2,values:['甲','a,b\n第二行','0']});assert.equal(files[0].tables[0].columns[1].nonEmpty,1);assert.equal(files[0].tables[0].rows[2].values[2],'=1+1');
});
test('preparation reparses originals with selected header/range and keeps original coordinates',async()=>{
  const file=upload('a.csv','title,,\n设备,数量,备注\n甲,2,a\n乙,3,b\n丙,4,c');
  const parsed=await parseRecognitionFiles([file],{selections:[{sheet:'CSV',headerRow:2,rowStart:4,rowEnd:5,columnStart:2,columnEnd:3}]});
  const table=parsed.files[0].tables[0];assert.equal(table.headerRow,2);assert.equal(table.columnStart,2);assert.equal(table.columns[0].column,2);assert.equal(table.columns[0].name,'数量');assert.equal(table.columns[0].nonEmpty,2);assert.deepEqual(table.rows,[{row:2,values:['','数量','备注']},{row:4,values:['','3','b']},{row:5,values:['','4','c']}]);
  const invalid=await parseRecognitionFiles([file],{selections:[{sheet:'CSV',headerRow:2,rowStart:3,rowEnd:999}]});assert.equal(invalid.files[0].status,'parse-failed');
});
test('DOCX paragraphs including table cells and text PDF pages have stable locators',async()=>{
  const {files}=await parseRecognitionFiles([upload('a.docx',docx()),upload('a.pdf',pdf())]);
  assert.equal(files[0].status,'parsed');assert.deepEqual(files[0].blocks.map(b=>[b.id,b.text]),[['paragraph-1','客户负责设备'],['paragraph-2','设备编码']]);
  assert.equal(files[1].status,'parsed');assert.equal(files[1].blocks[0].id,'page-1');assert.match(files[1].blocks[0].text,/Customer owns equipment/);
});
test('unsupported, corrupt, scanned/empty PDFs and malformed UTF-8 receive explicit independent file failures',async()=>{
  const {files}=await parseRecognitionFiles([upload('a.exe','hello'),upload('b.xlsx','bad'),upload('c.pdf',pdf('')),upload('d.csv',Buffer.from([0xff,0xfe]))]);
  assert.deepEqual(files.map(f=>f.status),['unsupported','parse-failed','unsupported','parse-failed']);assert.equal(files[2].error?.code,'UNSUPPORTED_CONTENT');
  assert.equal(files[0].size,5);assert.ok(files.every(f=>f.sha256.length===64));
});
test('rejects aggregate uploads above 16 MiB even when each file is under 8 MiB',async()=>{
  // Encoded length maps to 6 MiB per file, so three files violate only the aggregate 16 MiB bound.
  const big='A'.repeat(8*1024*1024);
  await assert.rejects(parseRecognitionFiles([{name:'a.csv',base64:big},{name:'b.csv',base64:big},{name:'c.csv',base64:big}]),(error:any)=>error.status===413&&/合计/.test(error.message));
});
test('a third concurrent parse is refused with a machine-readable Retry-After hint',async()=>{
 // The worker budget is two. The three calls start in the same tick, so the third
 // deterministically hits PARSER_BUSY before any worker can finish.
 const csv='id,label\n'+Array.from({length:2000},(_,i)=>`${i},x`).join('\n');
 const results=await Promise.allSettled([
  parseRecognitionFiles([upload('a.csv',csv)]),
  parseRecognitionFiles([upload('b.csv',csv)]),
  parseRecognitionFiles([upload('c.csv',csv)]),
 ]);
 const refused=results.filter(result=>result.status==='rejected') as PromiseRejectedResult[];
 assert.equal(refused.length,1);
 assert.equal((refused[0].reason as {status?:number}).status,429);
 assert.equal((refused[0].reason as {code?:string}).code,'PARSER_BUSY');
 assert.equal((refused[0].reason as {retryAfter?:number}).retryAfter,2);
 assert.match((refused[0].reason as Error).message,/解析任务繁忙/);
});
test('rejects oversized/invalid uploads and caps actual archive expansion and sparse cell dimensions',async()=>{
  await assert.rejects(parseRecognitionFiles([upload('a.csv',Buffer.alloc(8*1024*1024+1))]),(e:any)=>e.status===413);
  await assert.rejects(parseRecognitionFiles(Array.from({length:5},()=>upload('a.csv','a'))),(e:any)=>e.status===413);
  await assert.rejects(parseRecognitionFiles([{name:'a.csv',base64:'a!!!'}]),(e:any)=>e.code==='INVALID_FILE');
  const archive=zipSync({'word/document.xml':new Uint8Array(33*1024*1024)});const bomb=await parseRecognitionFiles([upload('bomb.docx',archive)]);assert.equal(bomb.files[0].error?.code,'PARSE_LIMIT');
  const sparse=await parseRecognitionFiles([upload('sparse.xlsx',xlsx('<row r="1048576"><c r="XFD1048576"><v>1</v></c></row>'))]);assert.equal(sparse.files[0].error?.code,'PARSE_LIMIT');
  const encrypted=await parseRecognitionFiles([upload('encrypted.xlsx',Buffer.from([0xd0,0xcf,0x11,0xe0,0xa1,0xb1,0x1a,0xe1]))]);assert.equal(encrypted.files[0].error?.code,'UNSUPPORTED_ENCRYPTION');
});
