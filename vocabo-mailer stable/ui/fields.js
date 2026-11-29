// Property-panel fields shared by the visual Builder and the Smart editor.
import { esc, icon } from './kit.js';

export const ALIGN_OPTS = ['left', 'center', 'right'];
export const IMAGE_FIELDS = new Set(['src', 'imageUrl', 'i1src', 'i2src', 'i3src', 'i4src', 'i5src', 'c1img', 'c2img', 'c3img']);

/** One field. field = [key, label, type, opts, step] */
export function fieldHtml([key, label, type, opts, step], value, scope, { canUpload = false } = {}) {
  const id = `f_${scope}_${key}`;
  const v = value ?? '';
  const base = `data-k="${key}" data-scope="${scope}" id="${id}"`;
  let input;
  switch (type) {
    case 'textarea': input = `<textarea class="textarea" ${base} rows="${String(v).length > 120 ? 5 : 3}">${esc(v)}</textarea>`; break;
    case 'code': input = `<textarea class="textarea code" ${base} rows="8" spellcheck="false">${esc(v)}</textarea>`; break;
    case 'number': input = `<input class="input" type="number" ${base} value="${esc(v)}" step="${step || 1}">`; break;
    case 'checkbox': return `<label class="check bld-field"><input type="checkbox" ${base} ${v ? 'checked' : ''}> ${esc(label)}</label>`;
    case 'color': {
      const hex = /^#[0-9a-f]{6}$/i.test(v) ? v : '#ffffff';
      input = `<div class="color-pair"><input type="color" value="${hex}" ${base}><input class="input mono" type="text" value="${esc(v)}" data-k="${key}" data-scope="${scope}" placeholder="none"></div>`; break;
    }
    case 'select': input = `<select class="select" ${base}>${opts.map((o) => { const [val, lab] = Array.isArray(o) ? o : [o, o.split(',')[0].replace(/'/g, '')]; return `<option value="${esc(val)}" ${val === v ? 'selected' : ''}>${esc(lab)}</option>`; }).join('')}</select>`; break;
    case 'align': return `<div class="bld-field"><label>${esc(label)}</label><div class="seg" data-alignfor="${key}" data-scope="${scope}">${ALIGN_OPTS.map((a) => `<button data-align="${a}" class="${v === a ? 'on' : ''}">${a}</button>`).join('')}</div></div>`;
    default:
      if (IMAGE_FIELDS.has(key)) {
        input = `<div class="row nowrap" style="gap:6px"><input class="input" type="text" ${base} value="${esc(v)}" placeholder="https://…">${canUpload ? `<button class="btn sm" data-upload="${key}" data-scope="${scope}" title="Upload an image" style="height:34px">${icon('upload', 'sm')}Upload</button>` : ''}</div>`;
      } else input = `<input class="input" type="text" ${base} value="${esc(v)}" ${type === 'url' ? 'placeholder="https://"' : ''}>`;
  }
  return `<div class="bld-field"><label for="${id}">${esc(label)}</label>${input}</div>`;
}

/** Wire every field inside `root`. onValue(scope, key, value, inputEl); onUpload(scope, key, button) optional. */
export function wireFields(root, { onValue, onUpload } = {}) {
  root.querySelectorAll('[data-k]').forEach((inp) => {
    inp.addEventListener(inp.type === 'checkbox' || inp.tagName === 'SELECT' ? 'change' : 'input', () => {
      let v = inp.type === 'checkbox' ? inp.checked : inp.value;
      if (inp.type === 'number') v = inp.value === '' ? 0 : Number(inp.value);
      onValue(inp.dataset.scope, inp.dataset.k, v, inp);
    });
  });
  root.querySelectorAll('[data-align]').forEach((btn) => btn.addEventListener('click', () => {
    const wrap = btn.closest('[data-alignfor]');
    wrap.querySelectorAll('[data-align]').forEach((x) => x.classList.toggle('on', x === btn));
    onValue(wrap.dataset.scope, wrap.dataset.alignfor, btn.dataset.align, btn);
  }));
  root.querySelectorAll('.color-pair').forEach((pair) => {
    const [picker, hex] = pair.querySelectorAll('input');
    picker.addEventListener('input', () => { hex.value = picker.value; });
    hex.addEventListener('input', () => { if (/^#[0-9a-f]{6}$/i.test(hex.value)) picker.value = hex.value; });
  });
  if (onUpload) root.querySelectorAll('[data-upload]').forEach((btn) => btn.addEventListener('click', () => onUpload(btn.dataset.scope, btn.dataset.upload, btn)));
}

/** Let the user pick an image and upload it; resolves the URL or null. */
export function pickImage(upload) {
  return new Promise((resolve) => {
    const inp = Object.assign(document.createElement('input'), { type: 'file', accept: 'image/png,image/jpeg,image/gif,image/webp' });
    inp.onchange = async () => {
      const f = inp.files[0];
      if (!f) return resolve(null);
      try { resolve(await upload(f)); } catch (e) { alert('Upload failed: ' + e.message); resolve(null); }
    };
    inp.click();
  });
}
