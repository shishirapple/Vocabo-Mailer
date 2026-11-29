// Smart Edit — turn the section model back into one email. Pure JS, no DOM.
import { renderBlock } from '../builder.js';

/** Row wrapper for a native block, matching the list it sits in. */
export function wrapBlock(inner, rowTag, attrs = '') {
  if (rowTag === 'tr') return `<tr${attrs}><td style="padding:0;vertical-align:top;">${inner}</td></tr>`;
  if (rowTag === 'raw') return attrs ? inner.replace(/^<(\w+)/, `<$1${attrs}`) : inner;
  return `<div${attrs}>${inner}</div>`;
}

export function renderSection(s, smart, rowTag, hook) {
  if (hook) { const h = hook(s, rowTag); if (h != null) return h; }
  if (s.kind === 'block') return wrapBlock(renderBlock(s.block, smart.settings), rowTag);
  if (s.kind === 'group') return s.open + s.children.map((c) => renderSection(c, smart, s.rowTag, hook)).join('') + s.close;
  return s.html;
}

/** The whole email. hook(section, rowTag) may return a replacement string (used by the canvas for markers). */
export function assemble(smart, hook) {
  const rowTag = smart.container?.rowTag || 'tr';
  return smart.shell.before + smart.sections.map((s) => renderSection(s, smart, rowTag, hook)).join('') + smart.shell.after;
}

/** CSS that native layout blocks need for mobile stacking; added once to the shell when the first native block is inserted. */
export const BLOCK_CSS_ID = 'vm-blocks';
export function ensureBlockCss(smart) {
  if (smart.shell.before.includes(BLOCK_CSS_ID) || smart.shell.after.includes(BLOCK_CSS_ID)) return false;
  const css = `<style id="${BLOCK_CSS_ID}">@media only screen and (max-width:620px){.col{display:block!important;width:100%!important;max-width:100%!important;box-sizing:border-box}.px{padding-left:20px!important;padding-right:20px!important}.vm-hide-mobile{display:none!important;max-height:0!important;overflow:hidden!important}}</style>`;
  const i = smart.shell.before.search(/<\/head>/i);
  if (i >= 0) smart.shell.before = smart.shell.before.slice(0, i) + css + smart.shell.before.slice(i);
  else {
    const b = smart.shell.before.search(/<body\b[^>]*>/i);
    if (b >= 0) { const e = smart.shell.before.indexOf('>', b) + 1; smart.shell.before = smart.shell.before.slice(0, e) + css + smart.shell.before.slice(e); }
    else smart.shell.before = css + smart.shell.before;
  }
  return true;
}
