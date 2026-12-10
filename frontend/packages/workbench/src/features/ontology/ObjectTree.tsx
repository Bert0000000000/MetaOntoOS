import React, { useState } from 'react';
import type { OntologyModel,OntologyObject } from '../../contracts/ontology.ts';
import { useWorkbenchUI } from '../../ui/WorkbenchUI';
import { objectPublicationLabel } from './ObjectVersions';
import type { ObjectPublicationContext } from './ObjectVersions';

export function ObjectTree({ objects, model, selectedId, query, onSelect, context }: { objects: OntologyObject[];model?:OntologyModel; selectedId: string; query: string; onSelect: (id: string) => void; context?: ObjectPublicationContext }) {
  const { Icon } = useWorkbenchUI();
  const [collapsed, setCollapsed] = useState<Set<string>>(new Set());
  const normalized = query.trim().toLocaleLowerCase();
  const visible = new Set<string>();
  const byId = new Map(objects.map(item => [item.id, item]));
  if (normalized) for (const object of objects) {
    if (`${object.name} ${object.key}`.toLocaleLowerCase().includes(normalized)) {
      let item: OntologyObject | undefined = object;
      while (item && !visible.has(item.id)) { visible.add(item.id); item = byId.get(item.parentId); }
    }
  }
  function branch(parentId: string, depth: number): React.ReactNode {
    return objects.filter(item => item.parentId === parentId && (!normalized || visible.has(item.id))).map(object => {
      const children = objects.some(item => item.parentId === object.id), closed = !normalized && collapsed.has(object.id);
      const publication = model ? objectPublicationLabel(model, object.id, context) : '';
      return <li key={object.id}>
        <div className={`moo-object-tree-row ${selectedId === object.id ? 'is-selected' : ''}`}>
          <button className="moo-object-tree-item" type="button" aria-label={`选择${object.name}`} aria-current={selectedId === object.id ? 'page' : undefined} onClick={() => onSelect(object.id)}><span className="moo-object-tree-label"><strong>{object.name}</strong>{model&&<small title={publication}>{publication}</small>}</span><small>{depth + 1}级</small></button>
          {children ? <button className="moo-object-tree-toggle" type="button" aria-label={`${closed ? '展开' : '收起'}${object.name}`} aria-expanded={!closed} onClick={() => setCollapsed(current => {
            const next = new Set(current); if (next.has(object.id)) next.delete(object.id); else next.add(object.id); return next;
          })}><Icon name={closed ? 'chevron-right' : 'chevron-down'} size={12} /></button> : null}
        </div>
        {children && !closed && <ul>{branch(object.id, depth + 1)}</ul>}
      </li>;
    });
  }
  return <nav className="moo-object-tree" aria-label="本体目录" tabIndex={0}>
    {normalized && !visible.size ? <p className="moo-object-muted">没有匹配的对象</p> : objects.length ? <ul>{branch('', 0)}</ul> : <p className="moo-object-muted">目录暂无对象</p>}
  </nav>;
}
