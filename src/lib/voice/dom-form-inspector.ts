/**
 * Runtime DOM Form Inspector & Semantic Control Binder.
 * Dynamically inspects actual rendered controls (inputs, selects, textareas,
 * checkboxes, radios, labels, dropdown options) inside active modals or pages,
 * highlights focused fields visually, and synchronizes React-controlled inputs.
 */

export interface DiscoveredDomField {
  id: string;
  label: string;
  tag: 'input' | 'select' | 'textarea';
  inputType: string;
  required: boolean;
  value: string;
  placeholder: string;
  options?: Array<{ value: string; label: string }>;
  element: HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement;
}

function resolveScopeContainer(): HTMLElement | null {
  if (typeof document === 'undefined') return null;
  const modalBody = document.querySelector<HTMLElement>('[data-voice-modal-body="true"]');
  if (modalBody) return modalBody.closest('[role="dialog"]') || modalBody.parentElement || modalBody;
  return document.querySelector<HTMLElement>('[data-voice-main="true"]') || document.body;
}

function findLabelForControl(el: HTMLElement): string {
  const container = el.closest('div, label');
  if (container) {
    const lbl = container.querySelector('label');
    if (lbl?.textContent) return lbl.textContent.replace(/\*/g, '').trim();
  }
  const aria = el.getAttribute('aria-label') || el.getAttribute('placeholder') || el.getAttribute('name') || '';
  return aria.trim();
}

export function inspectActiveDomForm(): DiscoveredDomField[] {
  const scope = resolveScopeContainer();
  if (!scope) return [];

  const controls = Array.from(
    scope.querySelectorAll<HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement>(
      'input:not([type="hidden"]):not([disabled]), select:not([disabled]), textarea:not([disabled])'
    )
  ).filter((el) => {
    // Ignore global voice assistant panel inputs themselves
    if (el.closest('[data-voice-assistant-chrome="true"]')) return false;
    return el.offsetParent !== null;
  });

  return controls.map((el, idx) => {
    const tag = el.tagName.toLowerCase() as 'input' | 'select' | 'textarea';
    const inputType = tag === 'input' ? (el as HTMLInputElement).type || 'text' : tag;
    const rawLabel = findLabelForControl(el);
    const labelTextEl = el.closest('div')?.querySelector('label')?.textContent || '';
    const required = el.required || labelTextEl.includes('*');

    const options =
      tag === 'select'
        ? Array.from((el as HTMLSelectElement).options).map((o) => ({
            value: o.value,
            label: (o.textContent || o.label || o.value).trim(),
          }))
        : undefined;

    return {
      id: el.id || `voice-dom-field-${idx}`,
      label: rawLabel || `Field ${idx + 1}`,
      tag,
      inputType,
      required,
      value:
        tag === 'input' && (inputType === 'checkbox' || inputType === 'radio')
          ? String((el as HTMLInputElement).checked)
          : el.value,
      placeholder: 'placeholder' in el ? el.placeholder || '' : '',
      options,
      element: el,
    };
  });
}

export function highlightDomField(fieldHints: string[]): boolean {
  if (typeof document === 'undefined') return false;
  const fields = inspectActiveDomForm();
  const normalizedHints = fieldHints.map((h) => h.toLowerCase());
  const found = fields.find((f) => {
    const hay = `${f.label} ${f.placeholder}`.toLowerCase();
    return normalizedHints.some((h) => hay.includes(h));
  });
  if (!found) return false;

  found.element.scrollIntoView({ behavior: 'smooth', block: 'center' });
  const prevOutline = found.element.style.outline;
  const prevShadow = found.element.style.boxShadow;
  found.element.style.outline = '2px solid #4f46e5';
  found.element.style.boxShadow = '0 0 0 3px rgba(79, 70, 229, 0.25)';
  setTimeout(() => {
    found.element.style.outline = prevOutline;
    found.element.style.boxShadow = prevShadow;
  }, 2400);
  return true;
}

/**
 * Sets value on an uncontrolled/React-controlled DOM input or select when no direct UI bridge key exists.
 */
export function setDomFieldValue(fieldHints: string[], value: string): boolean {
  const fields = inspectActiveDomForm();
  const normalizedHints = fieldHints.map((h) => h.toLowerCase());
  const found = fields.find((f) => {
    const hay = `${f.label} ${f.placeholder}`.toLowerCase();
    return normalizedHints.some((h) => hay.includes(h));
  });
  if (!found) return false;

  const el = found.element;
  el.scrollIntoView({ behavior: 'smooth', block: 'center' });

  if (found.tag === 'select') {
    const sel = el as HTMLSelectElement;
    const lowerVal = value.toLowerCase();
    const opt = Array.from(sel.options).find(
      (o) => o.value.toLowerCase() === lowerVal || o.text.toLowerCase().includes(lowerVal)
    );
    if (!opt) return false;
    const setter = Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype, 'value')?.set;
    setter?.call(sel, opt.value);
    sel.dispatchEvent(new Event('change', { bubbles: true }));
    return true;
  }

  if (found.tag === 'textarea') {
    const setter = Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value')?.set;
    setter?.call(el, value);
    el.dispatchEvent(new Event('input', { bubbles: true }));
    el.dispatchEvent(new Event('change', { bubbles: true }));
    return true;
  }

  const inp = el as HTMLInputElement;
  if (inp.type === 'checkbox') {
    const checked = /^(true|1|yes|enable|on|haan)$/i.test(value);
    if (inp.checked !== checked) inp.click();
    return true;
  }

  const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')?.set;
  setter?.call(inp, value);
  inp.dispatchEvent(new Event('input', { bubbles: true }));
  inp.dispatchEvent(new Event('change', { bubbles: true }));
  return true;
}
