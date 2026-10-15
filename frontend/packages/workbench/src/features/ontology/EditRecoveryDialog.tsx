import React from 'react';
import type { EditRecovery } from './edit-recovery';
import { useWorkbenchUI } from '../../ui/WorkbenchUI';
const text = (value: unknown) => value === undefined || value === '' ? '未填写' : typeof value === 'string' ? value : JSON.stringify(value);
export function EditRecoveryDialog({ recovery, onAccept, onBack, onCopy }: { recovery: EditRecovery; onAccept: () => void; onBack: () => void; onCopy?: () => void }) {
  const { Button, Modal } = useWorkbenchUI();
  return <Modal open title="核对最新修订" closeLabel="返回未提交编辑" onClose={onBack} className="moo-ontology-dialog" contentClassName="moo-object-modal-content"
    description="核对当前保存内容与未提交输入，再继续编辑。" footer={<div className="moo-object-form-actions"><Button onClick={onBack}>返回编辑</Button>{recovery.missing ? onCopy && <Button variant="primary" onClick={onCopy}>作为新定义继续</Button> : <Button variant="primary" onClick={onAccept}>{recovery.differences.some(item=>item.conflict)?'确认重放我的修改':'采用最新修订继续编辑'}</Button>}</div>}>
    {recovery.differences.some(item=>item.key==='semanticRefs'&&item.conflict)&&<p>关联语义有重叠修改。确认后采用下表的继续编辑内容；同一语义的竞争版本按本次选择恢复，其他语义引用保留。</p>}<p>当前已保存修订 {recovery.latest.revision}。继续编辑时保留最新属性和相关定义，再应用本次输入。</p>
    {recovery.missing ? <p className="moo-object-error">原定义已移除。未提交输入仍保留，可将内容作为新定义继续；所属对象已移除时，请先恢复对象。</p> : recovery.differences.length ? <div className="moo-object-table-wrap"><table className="moo-object-recovery-table"><thead><tr><th>字段</th><th>最新内容</th><th>我的输入</th><th>继续编辑的内容</th></tr></thead><tbody>{recovery.differences.map(item => <tr key={item.key}><th>{item.label}{item.conflict && <small>双方均有修改</small>}</th><td>{item.latest}</td><td>{item.mine}</td><td>{text(recovery.edit.value[item.key])}</td></tr>)}</tbody></table></div> : <p>可编辑字段没有差异，已读取最新属性和相关定义。</p>}
  </Modal>;
}
