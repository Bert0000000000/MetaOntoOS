// Self-check for the page-side helpers (__mo) and the property-modal interaction pattern,
// against a fixture DOM that mimics the workbench Field/Modal markup. No production impact.
import {attach,launchChrome,sleep} from './lib.mjs';

const FIXTURE=`<!doctype html><html><body>
<nav aria-label="本体业务导航"><button>本体目录</button><button>本体版本</button></nav>
<div role="tablist" aria-label="对象定义">
  <button role="tab" aria-selected="false">概览</button>
  <button role="tab" aria-selected="true">属性</button>
</div>
<section id="moo-object-properties"><button>新增属性</button>
  <table><tbody><tr><td>工单编号</td></tr></tbody></table>
</section>
<dialog open>
  <h2>新增属性</h2>
  <div class="moo-object-field"><label for="f1">属性名称</label><input id="f1" value=""></div>
  <div class="moo-object-field"><label for="f2">属性编码</label><input id="f2" value=""></div>
  <div class="moo-object-field"><label for="f3">业务类型</label>
    <select id="f3"><option value="string">文本</option><option value="number">数值</option><option value="date">日期</option></select>
  </div>
  <div class="moo-object-field"><label for="f4">属性来源</label>
    <select id="f4"><option value="source">来源属性</option><option value="platform">平台维护</option></select>
  </div>
  <label class="moo-object-checkbox"><input type="checkbox">必填</label>
  <button type="submit">保存本体草稿</button>
</dialog>
</body></html>`;

const HELPERS=`
window.__mo = {
  norm: t => (t||'').replace(/\\s+/g,' ').trim(),
  all: s => Array.from(document.querySelectorAll(s)),
  byText(sel, text){ return Array.from(document.querySelectorAll(sel)).find(n => this.norm(n.textContent) === text) || null; },
  btn(text){ return this.byText('button, [role="button"], a', text); },
  byField(label){
    const ls = Array.from(document.querySelectorAll('label')).filter(l => this.norm(l.textContent) === label);
    for (const l of ls){
      if (l.htmlFor){ const e = document.getElementById(l.htmlFor); if (e) return e; }
      const inner = l.querySelector('input,select,textarea'); if (inner) return inner;
    }
    return null;
  },
  setVal(el, val){
    if (!el) return false;
    const proto = el instanceof HTMLTextAreaElement ? HTMLTextAreaElement.prototype
      : el instanceof HTMLSelectElement ? HTMLSelectElement.prototype : HTMLInputElement.prototype;
    Object.getOwnPropertyDescriptor(proto,'value').set.call(el, val);
    el.dispatchEvent(new Event('input',{bubbles:true}));
    el.dispatchEvent(new Event('change',{bubbles:true}));
    return true;
  },
  focusField(label){ const e=this.byField(label); if(!e) return false; e.focus(); if(e.select) e.select(); return true; },
  selectByLabelText(label, wanted){
    const el = this.byField(label); if (!el) return {ok:false,why:'no-control'};
    const opts = Array.from(el.options || []);
    const opt = opts.find(o => this.norm(o.textContent) === wanted) || opts.find(o => o.value === wanted);
    if (!opt) return {ok:false,why:'no-option',options:opts.map(o=>this.norm(o.textContent))};
    this.setVal(el, opt.value);
    return {ok:true,value:opt.value,text:this.norm(opt.textContent)};
  },
  openDialog(){ return Array.from(document.querySelectorAll('dialog[open]')).map(d=>({title:(d.querySelector('h1,h2')||{}).textContent||'',text:(d.innerText||'').slice(0,800)})); },
  tab(label){ const b=Array.from(document.querySelectorAll('[role="tab"]')).find(x=>this.norm(x.textContent)===label); if(!b) return false; b.click(); return true; },
  nav(label){ const b=Array.from(document.querySelectorAll('nav[aria-label="本体业务导航"] button')).find(x=>this.norm(x.textContent)===label); if(!b) return false; b.click(); return true; }
};
true;`;

await launchChrome();
const p=await attach();
await p.navigate('data:text/html;charset=utf-8,'+encodeURIComponent(FIXTURE),{settle:800});
await p.ev(HELPERS);

const checks=[];
const check=(name,ok,detail)=>checks.push({name,passed:Boolean(ok),detail});

check('byField resolves label htmlFor target',await p.ev(`__mo.byField('属性名称')?.id`)==='f1',await p.ev(`__mo.byField('属性名称')?.id`));

await p.ev(`__mo.focusField('属性名称')`);
await p.send('Input.insertText',{text:'工单编号'});
check('Input.insertText sets a controlled-ish text field',await p.ev(`document.getElementById('f1').value`)==='工单编号',await p.ev(`document.getElementById('f1').value`));

const sel=await p.ev(`JSON.stringify(__mo.selectByLabelText('业务类型','数值'))`);
check('selectByLabelText maps 中文 label to option value',/number/.test(sel),sel);

const selBad=await p.ev(`JSON.stringify(__mo.selectByLabelText('业务类型','不存在的类型'))`);
check('selectByLabelText reports no-option with the real option list',/no-option/.test(selBad)&&/数值/.test(selBad),selBad);

check('tab() finds role=tab by label',await p.ev(`__mo.tab('属性')`),'tab 属性');
check('nav() finds business nav by label',await p.ev(`__mo.nav('本体版本')`),'nav 本体版本');
check('btn() finds action button by exact label',await p.ev(`Boolean(__mo.btn('新增属性'))`),'新增属性');
check('btn() is exact (does not match 保存本体草稿 by prefix 保存)',await p.ev(`!__mo.btn('保存')`),'保存');
check('openDialog lists the open dialog title',/新增属性/.test(await p.ev(`JSON.stringify(__mo.openDialog())`)),await p.ev(`JSON.stringify(__mo.openDialog())`));
check('checkbox inside label is clickable',await p.ev(`(()=>{const c=document.querySelector('label.moo-object-checkbox input');c.click();return c.checked;})()`),'必填');

const passed=checks.filter(c=>c.passed).length;
console.log(JSON.stringify({passed,total:checks.length,checks},null,2));
p.close();
process.exitCode=passed===checks.length?0:1;
