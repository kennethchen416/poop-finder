// Tiny DOM helper. Children are always added as text nodes (never parsed as HTML),
// so user content like codes, names and comments can't inject markup.

/**
 * h('button', { class: 'btn', onClick: fn, disabled: true }, 'Save')
 */
export function h(tag, props, ...children) {
  const el = document.createElement(tag);
  for (const [key, value] of Object.entries(props ?? {})) {
    if (value == null || value === false) continue;
    if (key === 'class') el.className = value;
    else if (key === 'dataset') Object.assign(el.dataset, value);
    else if (key.startsWith('on') && typeof value === 'function') el.addEventListener(key.slice(2).toLowerCase(), value);
    else if (key in el && typeof value !== 'string') el[key] = value;
    else el.setAttribute(key, value === true ? '' : String(value));
  }
  for (const child of children.flat(Infinity)) {
    if (child == null || child === false) continue;
    el.append(child instanceof Node ? child : document.createTextNode(String(child)));
  }
  return el;
}

let toastTimer;

/** Show a short message at the bottom of the screen. */
export function toast(message, { tone = 'info', sticky = false } = {}) {
  const el = document.getElementById('toast');
  if (!el) return;
  clearTimeout(toastTimer);
  el.textContent = message;
  el.dataset.tone = tone;
  el.hidden = false;
  if (!sticky) toastTimer = setTimeout(() => (el.hidden = true), tone === 'error' ? 6000 : 3500);
}

export function hideToast() {
  const el = document.getElementById('toast');
  if (el) el.hidden = true;
}

/**
 * Open the shared <dialog> with a form. onSubmit(formData, form) may throw to show an error
 * inline; return true to keep the dialog open.
 */
export function openFormDialog({ title, intro, body = [], submitLabel = 'Save', onSubmit, secondary = null, busyLabel = 'Working…' }) {
  const dialog = document.getElementById('dialog');
  const error = h('p', { class: 'form-error', role: 'alert', hidden: true });
  const notice = h('p', { class: 'form-notice', role: 'status', hidden: true });
  const submit = h('button', { type: 'submit', class: 'btn btn-primary' }, submitLabel);
  const form = h(
    'form',
    { class: 'form', novalidate: true },
    h(
      'header',
      { class: 'dialog-head' },
      h('h2', { id: 'dialog-title' }, title),
      h('button', { type: 'button', class: 'icon-btn', 'aria-label': 'Close', onClick: () => dialog.close() }, '✕'),
    ),
    intro ? h('p', { class: 'dialog-intro' }, intro) : null,
    body,
    error,
    notice,
    onSubmit ? h('div', { class: 'dialog-actions' }, secondary, submit) : secondary ? h('div', { class: 'dialog-actions' }, secondary) : null,
  );

  form.addEventListener('submit', async (event) => {
    event.preventDefault();
    if (!onSubmit) return;
    error.hidden = true;
    notice.hidden = true;
    submit.disabled = true;
    submit.textContent = busyLabel;
    try {
      const keepOpen = await onSubmit(new FormData(form), form);
      if (!keepOpen) dialog.close();
    } catch (err) {
      error.textContent = err?.message || 'Something went wrong.';
      error.hidden = false;
    } finally {
      submit.disabled = false;
      submit.textContent = submitLabel;
    }
  });

  dialog.replaceChildren(form);
  dialog.setAttribute('aria-labelledby', 'dialog-title');
  if (!dialog.open) dialog.showModal();
  const first = form.querySelector('input:not([type=hidden]):not([type=checkbox]):not([type=radio]), textarea, select');
  if (first && window.matchMedia('(hover: hover)').matches) first.focus();
  return {
    dialog,
    form,
    showError: (msg) => { notice.hidden = true; error.textContent = msg; error.hidden = false; },
    showNotice: (msg) => { error.hidden = true; notice.textContent = msg; notice.hidden = false; },
  };
}

export function closeDialog() {
  const dialog = document.getElementById('dialog');
  if (dialog?.open) dialog.close();
}

/** Labelled form field. */
export function field(label, input, hint) {
  const id = input.id || `f-${Math.random().toString(36).slice(2, 8)}`;
  input.id = id;
  return h('div', { class: 'field' }, h('label', { for: id }, label), input, hint ? h('p', { class: 'hint' }, hint) : null);
}

/** 1–5 star picker built from radio buttons (keyboard and screen-reader friendly). */
export function starPicker(name, legend, value = 0) {
  const words = ['', 'Awful', 'Poor', 'Okay', 'Good', 'Excellent'];
  return h(
    'fieldset',
    { class: 'stars-input' },
    h('legend', null, legend),
    h(
      'div',
      { class: 'stars-row' },
      [5, 4, 3, 2, 1].map((n) => {
        const id = `${name}-${n}`;
        return [
          h('input', { type: 'radio', name, id, value: String(n), checked: n === value }),
          h('label', { for: id, title: words[n] }, h('span', { class: 'sr-only' }, `${n} – ${words[n]}`), '★'),
        ];
      }),
    ),
  );
}
