/**
 * Accessibility safety net for the whole app.
 *
 * Most forms use the pattern  <div class="field"><label>Name</label><input/></div>
 * where the label is visible but not linked to its control, so screen readers announce
 * only the placeholder and tapping the label does not focus the field. This watcher links
 * them (id + htmlFor) and makes inline error messages announce themselves, for every
 * screen, including ones rendered later.
 */
let seq = 0;

function linkField(field: Element) {
  const label = field.querySelector(':scope > label');
  if (!(label instanceof HTMLLabelElement) || label.htmlFor || label.querySelector('input,select,textarea')) return;
  const controls = field.querySelectorAll('input:not([type=hidden]),select,textarea');
  if (controls.length !== 1) return;
  const control = controls[0] as HTMLElement;
  if (!control.id) control.id = `f${++seq}`;
  label.htmlFor = control.id;
}

function markError(el: Element) {
  if (!el.hasAttribute('role') && !el.hasAttribute('aria-live')) el.setAttribute('role', 'alert');
}

function scan(root: ParentNode) {
  root.querySelectorAll('.field').forEach(linkField);
  root.querySelectorAll('p.error, div.error').forEach(markError);
}

export function startA11yWatcher() {
  if (typeof window === 'undefined' || !('MutationObserver' in window)) return;
  let queued = false;
  const run = () => { queued = false; scan(document); };
  new MutationObserver(() => { if (!queued) { queued = true; requestAnimationFrame(run); } })
    .observe(document.body, { childList: true, subtree: true });
  run();
}
