import React, { createContext, useContext, useId } from 'react';
import type { ButtonHTMLAttributes, ComponentType, InputHTMLAttributes, ReactNode } from 'react';

export interface WorkbenchUI {
  Icon: ComponentType<{ name: 'object' | 'chevron-down' | 'chevron-right'; size?: number }>;
  Button: ComponentType<ButtonHTMLAttributes<HTMLButtonElement> & { variant?: 'primary' | 'ghost' | 'outline' | 'toolbar'; size?: 'md' | 'sm'; icon?: ReactNode }>;
  Input: ComponentType<InputHTMLAttributes<HTMLInputElement> & { icon?: ReactNode }>;
  Modal: ComponentType<{ open: boolean; onClose: () => void; title: string; closeLabel: string; description?: string; children?: ReactNode; footer?: ReactNode; className?: string; contentClassName?: string }>;
}
const UI = createContext<WorkbenchUI | null>(null);
export function WorkbenchUIProvider({ value, children }: { value: WorkbenchUI; children: ReactNode }) { return <UI.Provider value={value}>{children}</UI.Provider>; }
export function useWorkbenchUI(): WorkbenchUI { const ui = useContext(UI); if (!ui) throw new Error('Workbench UI host is missing.'); return ui; }
export function Field({ label, hint, children }: { label: string; hint?: string; children: ReactNode }) {
  const id = useId(), hintId = `${id}-hint`;
  const control = React.isValidElement<{ id?: string; 'aria-describedby'?: string }>(children) ? React.cloneElement(children, { id, 'aria-describedby': hint ? hintId : undefined }) : children;
  return <div className="moo-object-field"><label htmlFor={id}>{label}</label>{control}{hint && <small id={hintId}>{hint}</small>}</div>;
}
