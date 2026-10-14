/** Explicit local UI experience; no account/password is sent before Auth is connected. */
export function enterLocalWorkbench() {
  const form = document.createElement('form');
  form.method = 'POST'; form.action = '/metaontoos-platform/preview-entry';
  document.body.appendChild(form); form.submit();
}
