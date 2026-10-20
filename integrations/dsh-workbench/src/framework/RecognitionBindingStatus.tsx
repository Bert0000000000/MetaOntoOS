import React from 'react';

export type RecognitionBindingState = {
  bound: boolean;
  sessionId: string;
  status: 'idle' | 'binding' | 'bound' | 'not-ready' | 'login-required' | 'forbidden' | 'unavailable';
  retryable: boolean;
  message?: string;
  code?: string;
  httpStatus?: number;
};

export function RecognitionBindingStatus({ state, onRetry }: { state: RecognitionBindingState; onRetry: () => void }) {
  if (state.status === 'idle' || state.bound) return null;
  return <aside className="moo-recognition-binding" role="status" aria-live="polite" data-binding-status={state.status}>
    <div><strong>会话账号绑定</strong><p>{state.message}</p>
      {state.code && <small>{state.code + (state.httpStatus ? ` · HTTP ${state.httpStatus}` : '')}</small>}
    </div>
    <button type="button" disabled={!state.retryable} onClick={onRetry}>重试绑定</button>
  </aside>;
}
