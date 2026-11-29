// Outlook (VML / MSO) mirroring — string edits on conditional-comment text. Pure.
// A Canva button looks like:
//   <!--[if mso]><v:roundrect href="https://…" style="height:41px;width:234px;" arcsize="25%" fillcolor="#047244">
//     <v:stroke dashstyle="Solid" weight="0px" color="#047244"/><v:textbox …><center style="color:#e9efff;…">Start</center></v:textbox></v:roundrect><![endif]-->

import { toHex } from './style.js';

const escAttr = (s) => String(s).replace(/&/g, '&amp;').replace(/"/g, '&quot;');
const escText = (s) => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');

export const hasButtonVml = (data) => /<v:(roundrect|rect)\b/i.test(data || '');

export function vmlInfo(data) {
  const tag = (data.match(/<v:(?:roundrect|rect)\b[^>]*>/i) || [''])[0];
  const attr = (n) => (tag.match(new RegExp(`\\b${n}\\s*=\\s*"([^"]*)"`, 'i')) || [])[1] ?? null;
  return {
    href: attr('href'),
    fill: attr('fillcolor'),
    arcsize: attr('arcsize'),
    height: +((attr('style') || '').match(/height\s*:\s*(\d+)/i) || [])[1] || null,
    text: (data.match(/<center\b[^>]*>([\s\S]*?)<\/center>/i) || [])[1] ?? null,
  };
}

function setVAttr(data, name, value) {
  return data.replace(/<v:(roundrect|rect)\b[^>]*>/i, (tag) => {
    const re = new RegExp(`(\\b${name}\\s*=\\s*")[^"]*(")`, 'i');
    return re.test(tag) ? tag.replace(re, `$1${escAttr(value)}$2`) : tag.replace(/(\s*\/?>)$/, ` ${name}="${escAttr(value)}"$1`);
  });
}

export const vmlHref = (data, href) => setVAttr(data, 'href', href);

/** Fill colour; the stroke follows only when it matched the old fill (otherwise it is a deliberate border). */
export function vmlFill(data, color) {
  const old = toHex(vmlInfo(data).fill);
  let out = setVAttr(data, 'fillcolor', color);
  out = out.replace(/<v:stroke\b[^>]*>/gi, (tag) => tag.replace(/(\bcolor\s*=\s*")([^"]*)(")/i, (m, a, c, b) => (toHex(c) === old ? a + color + b : m)));
  return out.replace(/(<v:(?:roundrect|rect)\b[^>]*\bstrokecolor\s*=\s*")([^"]*)(")/i, (m, a, c, b) => (toHex(c) === old ? a + color + b : m));
}

export function vmlTextColor(data, color) {
  return data.replace(/<center\b[^>]*>/gi, (tag) => {
    if (/style\s*=\s*"/i.test(tag)) {
      return tag.replace(/style\s*=\s*"([^"]*)"/i, (m, st) => `style="${/(^|;)\s*color\s*:/i.test(st) ? st.replace(/((?:^|;)\s*color\s*:\s*)[^;]*/i, `$1${color}`) : `${st.replace(/;?\s*$/, ';')}color:${color}`}"`);
    }
    return tag.replace(/<center\b/i, `<center style="color:${color}"`);
  });
}

export const vmlText = (data, text) => data.replace(/(<center\b[^>]*>)[\s\S]*?(<\/center>)/i, `$1${escText(text)}$2`);

/** arcsize % from a CSS radius and the VML height. */
export function vmlRadius(data, radiusPx) {
  const h = vmlInfo(data).height || 40;
  const pct = Math.max(0, Math.min(50, Math.round((radiusPx / h) * 100)));
  return setVAttr(data, 'arcsize', `${pct}%`);
}

/** Image width in an Outlook wrapper comment: width="31" style="width:31px" → new width. */
export function msoWidth(data, oldW, newW) {
  return data
    .replace(new RegExp(`(\\bwidth\\s*=\\s*["']?)${oldW}(["'\\s>])`, 'g'), `$1${newW}$2`)
    .replace(new RegExp(`(width\\s*:\\s*)${oldW}px`, 'g'), `$1${newW}px`);
}
