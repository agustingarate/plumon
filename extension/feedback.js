import { noticeMarkup } from './feedback-ui.js';

const timers = new WeakMap();

export function notice(target, title = '', { description = '', kind = 'info' } = {}) {
  if (!target) return;
  const timer = timers.get(target);
  clearTimeout(timer);
  timers.delete(target);
  if (!title) {
    const alert = target.firstElementChild;
    if (!alert?.matches('.feedback-alert:not([data-closing])')) return;
    if (target.ownerDocument.defaultView.matchMedia('(prefers-reduced-motion: reduce)').matches) {
      alert.remove();
      return;
    }
    alert.dataset.closing = '';
    alert.inert = true;
    const remove = () => alert.remove();
    alert.addEventListener('animationend', remove, { once: true });
    setTimeout(remove, 180);
    return;
  }

  const template = target.ownerDocument.createElement('template');
  template.innerHTML = noticeMarkup[kind];
  const alert = template.content.firstElementChild;
  alert.querySelector('[data-slot="alert-title"]').textContent = title;
  const detail = alert.querySelector('[data-slot="alert-description"]');
  detail.textContent = description;
  detail.hidden = !description;
  alert.querySelector('[data-dismiss-notice]').onclick = () => notice(target);
  target.replaceChildren(alert);
  if (kind === 'success') timers.set(target, setTimeout(() => notice(target), 6500));
}
