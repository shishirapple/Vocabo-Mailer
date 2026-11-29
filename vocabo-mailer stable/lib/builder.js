// Visual builder model: block schemas, email-safe HTML renderer, starter layouts.
// Pure functions — no DOM — so the same renderer runs in the editor and in tests.

import { escapeHtml as esc, uid } from './util.js';

export const BN_FONT = "'Noto Sans Bengali','Hind Siliguri',Arial,Helvetica,sans-serif";

export const DEFAULT_SETTINGS = {
  bg: '#eef2f0',
  contentBg: '#ffffff',
  width: 600,
  radius: 16,
  font: BN_FONT,
  accent: '#06703f',
  linkColor: '#06703f',
};

const COMMON = { pt: 12, pb: 12, px: 32, bg: '' };

function colDefaults(n, title, text) {
  return { [`c${n}img`]: '', [`c${n}title`]: title, [`c${n}text`]: text, [`c${n}btn`]: '', [`c${n}url`]: 'https://vocabo.ai' };
}
function colFields(count) {
  const out = [];
  for (let n = 1; n <= count; n++) out.push([`c${n}img`, `Column ${n} — image URL (optional)`, 'url'], [`c${n}title`, `Column ${n} — title`, 'text'], [`c${n}text`, `Column ${n} — text`, 'textarea'], [`c${n}btn`, `Column ${n} — button text (optional)`, 'text'], [`c${n}url`, `Column ${n} — button link`, 'url']);
  return out;
}

// ---------- block catalogue ----------
export const BLOCKS = {
  logo: {
    label: 'Logo', icon: 'gem', group: 'Basic',
    defaults: { brand: 'Vocabo', accentFirst: true, imageUrl: '', imageWidth: 140, size: 28, color: '#111111', align: 'center', pt: 22, pb: 14 },
    fields: [
      ['brand', 'Brand text', 'text'], ['accentFirst', 'Colour first letter with accent', 'checkbox'],
      ['imageUrl', 'Logo image URL (optional, https://)', 'url'], ['imageWidth', 'Image width (px)', 'number'],
      ['size', 'Text size', 'number'], ['color', 'Text colour', 'color'], ['align', 'Align', 'align'],
    ],
  },
  heading: {
    label: 'Heading', icon: 'heading', group: 'Basic',
    defaults: { text: 'হ্যালো {{name|বন্ধু}} 👋', size: 28, color: '#111111', align: 'left', weight: 'bold', pt: 20, pb: 6 },
    fields: [['text', 'Text', 'textarea'], ['size', 'Size', 'number'], ['color', 'Colour', 'color'], ['align', 'Align', 'align'], ['weight', 'Weight', 'select', ['bold', 'normal']]],
  },
  text: {
    label: 'Text', icon: 'text', group: 'Basic',
    defaults: { text: 'এখানে তোমার মেসেজ লেখো। **Bold**, *italic* আর [link](https://example.com) কাজ করে।', size: 16, color: '#333333', align: 'left', lineHeight: 1.7, pt: 8, pb: 8 },
    fields: [['text', 'Text', 'textarea'], ['size', 'Size', 'number'], ['color', 'Colour', 'color'], ['align', 'Align', 'align'], ['lineHeight', 'Line height', 'number', null, 0.1]],
  },
  button: {
    label: 'Button', icon: 'button', group: 'Basic',
    defaults: { text: 'এখনই শুরু করো →', url: 'https://example.com', btnBg: '', btnColor: '#ffffff', size: 17, radius: 40, align: 'center', full: false, pt: 20, pb: 20 },
    fields: [['text', 'Button text', 'text'], ['url', 'Link (https://)', 'url'], ['btnBg', 'Button colour (blank = accent)', 'color'], ['btnColor', 'Text colour', 'color'],
      ['size', 'Text size', 'number'], ['radius', 'Roundness', 'number'], ['align', 'Align', 'align'], ['full', 'Full width', 'checkbox']],
  },
  image: {
    label: 'Image', icon: 'image', group: 'Basic',
    defaults: { src: '', alt: 'Image', link: '', width: 100, radius: 0, align: 'center', pt: 0, pb: 0, px: 0 },
    fields: [['src', 'Image URL (must be https://)', 'url'], ['alt', 'Alt text', 'text'], ['link', 'Link when clicked (optional)', 'url'],
      ['width', 'Width (%)', 'number'], ['radius', 'Corner radius', 'number'], ['align', 'Align', 'align']],
  },
  banner: {
    label: 'Banner strip', icon: 'flag', group: 'Layout',
    defaults: { text: 'Limited time offer', size: 21, color: '#ffffff', align: 'center', bg: '__accent__', pt: 12, pb: 12 },
    fields: [['text', 'Text', 'text'], ['size', 'Size', 'number'], ['color', 'Text colour', 'color'], ['align', 'Align', 'align']],
  },
  offer: {
    label: 'Big offer', icon: 'percent', group: 'Marketing',
    defaults: { big: '৬০%', small: 'ছাড়ে', bigColor: '#f37021', bigSize: 88, smallSize: 24, smallColor: '#111111', align: 'center', pt: 0, pb: 4 },
    fields: [['big', 'Big text', 'text'], ['small', 'Small text', 'text'], ['bigColor', 'Big colour', 'color'], ['bigSize', 'Big size', 'number'],
      ['smallColor', 'Small colour', 'color'], ['smallSize', 'Small size', 'number'], ['align', 'Align', 'align']],
  },
  columns: {
    label: '2 cards', icon: 'columns', group: 'Layout',
    defaults: {
      lTitle: 'Resilient', lSub: '/rɪˈzɪliənt/ · adjective', lText: 'সহজে হার না মানা', lBg: '#e8f4ee', lColor: '#06703f',
      rTitle: 'Eloquent', rSub: '/ˈeləkwənt/ · adjective', rText: 'সুন্দর ও স্পষ্টভাবে কথা বলতে পারে', rBg: '#fff3ea', rColor: '#d9581a',
      cardRadius: 12, pt: 6, pb: 6, px: 24,
    },
    fields: [
      ['lTitle', 'Left — title', 'text'], ['lSub', 'Left — small line', 'text'], ['lText', 'Left — text', 'textarea'], ['lBg', 'Left — card colour', 'color'], ['lColor', 'Left — title colour', 'color'],
      ['rTitle', 'Right — title', 'text'], ['rSub', 'Right — small line', 'text'], ['rText', 'Right — text', 'textarea'], ['rBg', 'Right — card colour', 'color'], ['rColor', 'Right — title colour', 'color'],
      ['cardRadius', 'Card roundness', 'number'],
    ],
  },
  callout: {
    label: 'Quote / tip', icon: 'quote', group: 'Marketing',
    defaults: { text: '**Example:** *She stayed resilient after failing.*\nপ্রথমবার ব্যর্থ হয়েও সে হাল ছাড়েনি।', size: 15, color: '#333333', boxBg: '#f7f9f8', border: '', pt: 12, pb: 12 },
    fields: [['text', 'Text', 'textarea'], ['size', 'Size', 'number'], ['color', 'Text colour', 'color'], ['boxBg', 'Box colour', 'color'], ['border', 'Left line colour (blank = accent)', 'color']],
  },
  divider: {
    label: 'Divider', icon: 'minus', group: 'Layout',
    defaults: { color: '#eeeeee', thickness: 1, pt: 12, pb: 12 },
    fields: [['color', 'Colour', 'color'], ['thickness', 'Thickness', 'number']],
  },
  spacer: {
    label: 'Spacer', icon: 'spacer', group: 'Layout',
    defaults: { height: 24, pt: 0, pb: 0 },
    fields: [['height', 'Height (px)', 'number']],
  },
  footer: {
    label: 'Footer', icon: 'footer', group: 'Basic',
    defaults: { text: "You're receiving this because you signed up for Vocabo.", unsubText: 'আর ইমেইল পেতে না চাইলে', unsubLabel: 'unsubscribe করো', size: 12, color: '#999999', align: 'center', topLine: true, pt: 18, pb: 24 },
    fields: [['text', 'Text', 'textarea'], ['unsubText', 'Unsubscribe sentence', 'text'], ['unsubLabel', 'Unsubscribe link text', 'text'],
      ['size', 'Size', 'number'], ['color', 'Colour', 'color'], ['align', 'Align', 'align'], ['topLine', 'Line above', 'checkbox']],
  },
  coupon: {
    label: 'Coupon code', icon: 'ticket', group: 'Marketing',
    defaults: { label: 'তোমার কুপন কোড', code: '{{coupon|VOCABO60}}', note: 'মেয়াদ: {{expiry|৭ দিন}}', boxBg: '#fff7ed', border: '#f37021', codeColor: '#c2410c', align: 'center', pt: 8, pb: 8 },
    fields: [['label', 'Label', 'text'], ['code', 'Code (use {{coupon}} for per-person codes)', 'text'], ['note', 'Small note', 'text'],
      ['boxBg', 'Box colour', 'color'], ['border', 'Dashed border colour', 'color'], ['codeColor', 'Code colour', 'color']],
  },
  icons: {
    label: 'Icon row', icon: 'atSign', group: 'Social',
    defaults: {
      i1src: 'https://email-template-assets.pages.dev/icons/envelope-icon.png', i1href: 'mailto:vocabolabs@gmail.com', i1alt: 'Email',
      i2src: 'https://email-template-assets.pages.dev/icons/whatsapp-icon.png', i2href: 'https://wa.me/', i2alt: 'WhatsApp',
      i3src: 'https://email-template-assets.pages.dev/icons/facebook-icon.png', i3href: 'https://www.facebook.com/vocaboai', i3alt: 'Facebook',
      i4src: '', i4href: '', i4alt: '', i5src: '', i5href: '', i5alt: '',
      size: 28, gap: 18, align: 'center', pt: 16, pb: 16,
    },
    fields: [
      ['size', 'Icon size (px)', 'number'], ['gap', 'Space between (px)', 'number'], ['align', 'Align', 'align'],
      ...[1, 2, 3, 4, 5].flatMap((n) => [[`i${n}src`, `Icon ${n} — image URL`, 'url'], [`i${n}href`, `Icon ${n} — link`, 'url'], [`i${n}alt`, `Icon ${n} — name`, 'text']]),
    ],
  },
  columns2: {
    label: '2 columns', icon: 'columns', group: 'Layout',
    defaults: {
      ...colDefaults(1, 'Feature one', 'A short line about it.'), ...colDefaults(2, 'Feature two', 'A short line about it.'),
      colBg: '#f5f7f6', colRadius: 12, titleColor: '#111111', textColor: '#444444', textAlign: 'center', pt: 8, pb: 8, px: 24,
    },
    fields: [...colFields(2), ['colBg', 'Column background', 'color'], ['colRadius', 'Column roundness', 'number'], ['titleColor', 'Title colour', 'color'], ['textColor', 'Text colour', 'color'], ['textAlign', 'Text align', 'align']],
  },
  columns3: {
    label: '3 columns', icon: 'grid', group: 'Layout',
    defaults: {
      ...colDefaults(1, 'Learn', 'Daily words'), ...colDefaults(2, 'Practise', 'Quick quizzes'), ...colDefaults(3, 'Speak', 'AI partner'),
      colBg: '#f5f7f6', colRadius: 12, titleColor: '#111111', textColor: '#444444', textAlign: 'center', pt: 8, pb: 8, px: 20,
    },
    fields: [...colFields(3), ['colBg', 'Column background', 'color'], ['colRadius', 'Column roundness', 'number'], ['titleColor', 'Title colour', 'color'], ['textColor', 'Text colour', 'color'], ['textAlign', 'Text align', 'align']],
  },
  imageText: {
    label: 'Image + text', icon: 'image', group: 'Layout',
    defaults: { src: '', alt: 'Image', side: 'left', imgWidth: 40, title: 'A clear title', text: 'Explain the idea in one or two short sentences.', btnText: 'Learn more', btnUrl: 'https://vocabo.ai', titleColor: '#111111', textColor: '#444444', btnBg: '', btnColor: '#ffffff', pt: 12, pb: 12, px: 24 },
    fields: [['src', 'Image URL (https://)', 'url'], ['alt', 'Alt text', 'text'], ['side', 'Image side', 'select', ['left', 'right']], ['imgWidth', 'Image width (%)', 'number'],
      ['title', 'Title', 'text'], ['text', 'Text', 'textarea'], ['btnText', 'Button text (blank = no button)', 'text'], ['btnUrl', 'Button link', 'url'],
      ['titleColor', 'Title colour', 'color'], ['textColor', 'Text colour', 'color'], ['btnBg', 'Button colour (blank = accent)', 'color'], ['btnColor', 'Button text colour', 'color']],
  },
  html: {
    label: 'Custom HTML', icon: 'code', group: 'Advanced',
    defaults: { code: '<p style="margin:0;font-family:Arial;color:#333">Custom HTML here</p>', pt: 8, pb: 8 },
    fields: [['code', 'HTML (inline styles only)', 'code']],
  },
};

export const COMMON_FIELDS = [
  ['bg', 'Block background', 'color'],
  ['pt', 'Space above', 'number'],
  ['pb', 'Space below', 'number'],
  ['px', 'Side padding', 'number'],
];

export const SETTINGS_FIELDS = [
  ['accent', 'Accent colour (buttons, banners)', 'color'],
  ['linkColor', 'Link colour', 'color'],
  ['bg', 'Outer background', 'color'],
  ['contentBg', 'Email background', 'color'],
  ['width', 'Email width (px)', 'number'],
  ['radius', 'Corner radius', 'number'],
  ['font', 'Font', 'select', [BN_FONT, 'Arial,Helvetica,sans-serif', "Georgia,'Times New Roman',serif", "'Trebuchet MS',Arial,sans-serif"]],
];

export function newBlock(type, overrides = {}) {
  return { id: uid(), type, ...COMMON, ...structuredClone(BLOCKS[type].defaults), ...overrides };
}

// ---------- rendering ----------
const attr = (s) => esc(String(s ?? ''));
const safeUrl = (u) => {
  u = String(u || '').trim();
  if (/^(https?:|mailto:|tel:|\{\{)/i.test(u)) return u;
  if (!u) return '';
  return 'https://' + u.replace(/^\/+/, '');
};

/** Tiny formatter: escape, then **bold**, *italic*, [text](url), newlines. */
export function fmt(text, s) {
  let h = esc(text || '');
  h = h.replace(/\[([^\]]+)\]\(([^)\s]+)\)/g, (_, t, u) => `<a href="${attr(safeUrl(u.replace(/&amp;/g, '&')))}" style="color:${s.linkColor};text-decoration:underline;">${t}</a>`);
  h = h.replace(/\*\*([^*]+)\*\*/g, '<b>$1</b>');
  h = h.replace(/(^|[^*])\*([^*\n]+)\*/g, '$1<i>$2</i>');
  return h.replace(/\r?\n/g, '<br>');
}

function wrap(b, s, inner, align = 'left') {
  const bg = b.bg === '__accent__' ? s.accent : b.bg;
  const px = Number(b.px) || 0;
  return `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0"${bg ? ` bgcolor="${attr(bg)}"` : ''} style="border-collapse:collapse;${bg ? `background:${attr(bg)};` : ''}"><tr><td${px > 20 ? ' class="px"' : ''} align="${align}" style="padding:${+b.pt || 0}px ${px}px ${+b.pb || 0}px;font-family:${s.font};">${inner}</td></tr></table>`;
}

const R = {
  logo(b, s) {
    if (b.imageUrl) return wrap(b, s, `<img src="${attr(safeUrl(b.imageUrl))}" width="${+b.imageWidth || 140}" alt="${attr(b.brand)}" style="display:inline-block;width:${+b.imageWidth || 140}px;max-width:100%;height:auto;border:0;">`, b.align);
    const brand = String(b.brand || '');
    const chars = Array.from(brand);
    const label = b.accentFirst && chars.length ? `<span style="color:${s.accent};">${esc(chars[0])}</span>${esc(chars.slice(1).join(''))}` : esc(brand);
    return wrap(b, s, `<div style="font-family:Arial,Helvetica,sans-serif;font-size:${+b.size}px;font-weight:bold;color:${attr(b.color)};line-height:1.2;">${label}</div>`, b.align);
  },
  heading: (b, s) => wrap(b, s, `<div style="font-size:${+b.size}px;font-weight:${b.weight === 'normal' ? 'normal' : 'bold'};color:${attr(b.color)};line-height:1.3;">${fmt(b.text, s)}</div>`, b.align),
  text: (b, s) => wrap(b, s, `<div style="font-size:${+b.size}px;color:${attr(b.color)};line-height:${+b.lineHeight || 1.6};">${fmt(b.text, s)}</div>`, b.align),
  button(b, s) {
    const bg = b.btnBg || s.accent;
    const a = `<a href="${attr(safeUrl(b.url) || '#')}" target="_blank" style="display:${b.full ? 'block' : 'inline-block'};padding:16px 36px;font-family:${s.font};font-size:${+b.size}px;font-weight:bold;color:${attr(b.btnColor)};text-decoration:none;border-radius:${+b.radius}px;text-align:center;">${esc(b.text)}</a>`;
    return wrap(b, s, `<table role="presentation" cellpadding="0" cellspacing="0" border="0"${b.full ? ' width="100%"' : ''} style="border-collapse:separate;${b.align === 'center' ? 'margin:0 auto;' : b.align === 'right' ? 'margin-left:auto;' : ''}"><tr><td align="center" bgcolor="${attr(bg)}" style="border-radius:${+b.radius}px;background:${attr(bg)};">${a}</td></tr></table>`, b.align);
  },
  image(b, s) {
    const w = Math.round(((+b.width || 100) / 100) * (s.width - 2 * (+b.px || 0)));
    if (!b.src) return wrap(b, s, `<div style="background:#f1f3f2;border:2px dashed #c9d1cd;color:#7c8984;font-family:Arial;font-size:14px;padding:46px 10px;text-align:center;border-radius:${+b.radius}px;">Image — add an https:// URL</div>`, b.align);
    let img = `<img src="${attr(safeUrl(b.src))}" width="${w}" alt="${attr(b.alt)}" style="display:block;width:100%;max-width:${w}px;height:auto;border:0;border-radius:${+b.radius}px;${b.align === 'center' ? 'margin:0 auto;' : ''}">`;
    if (b.link) img = `<a href="${attr(safeUrl(b.link))}" target="_blank">${img}</a>`;
    return wrap(b, s, img, b.align);
  },
  banner: (b, s) => wrap(b, s, `<div style="font-size:${+b.size}px;font-weight:bold;color:${attr(b.color)};line-height:1.3;">${fmt(b.text, s)}</div>`, b.align),
  offer: (b, s) => wrap(b, s, `<span style="font-size:${+b.bigSize}px;line-height:1.1;font-weight:bold;color:${attr(b.bigColor)};">${esc(b.big)}</span>${b.small ? ` <span style="font-size:${+b.smallSize}px;font-weight:bold;color:${attr(b.smallColor)};">${esc(b.small)}</span>` : ''}`, b.align),
  columns(b, s) {
    const card = (p) => `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="border-collapse:separate;background:${attr(b[p + 'Bg'])};border-radius:${+b.cardRadius}px;"><tr><td style="padding:16px 18px;font-family:${s.font};">
      ${b[p + 'Title'] ? `<div style="font-size:20px;font-weight:bold;color:${attr(b[p + 'Color'])};line-height:1.3;">${fmt(b[p + 'Title'], s)}</div>` : ''}
      ${b[p + 'Sub'] ? `<div style="font-size:13px;color:#777777;padding:2px 0 6px;">${fmt(b[p + 'Sub'], s)}</div>` : ''}
      ${b[p + 'Text'] ? `<div style="font-size:15px;color:#222222;line-height:1.5;">${fmt(b[p + 'Text'], s)}</div>` : ''}
    </td></tr></table>`;
    return wrap(b, s, `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0"><tr>
      <td class="col" width="50%" valign="top" style="padding:6px;">${card('l')}</td>
      <td class="col" width="50%" valign="top" style="padding:6px;">${card('r')}</td></tr></table>`);
  },
  callout: (b, s) => wrap(b, s, `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="border-left:4px solid ${attr(b.border || s.accent)};background:${attr(b.boxBg)};"><tr><td style="padding:14px 16px;font-family:${s.font};font-size:${+b.size}px;line-height:1.6;color:${attr(b.color)};">${fmt(b.text, s)}</td></tr></table>`),
  divider: (b, s) => wrap(b, s, `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0"><tr><td style="border-top:${+b.thickness || 1}px solid ${attr(b.color)};font-size:0;line-height:0;height:0;">&nbsp;</td></tr></table>`),
  spacer: (b, s) => wrap({ ...b, px: 0 }, s, `<div style="height:${+b.height || 0}px;line-height:${+b.height || 0}px;font-size:1px;">&nbsp;</div>`),
  footer(b, s) {
    const unsub = b.unsubLabel ? `${esc(b.unsubText || '')} <a href="{{unsubscribe}}" style="color:${attr(b.color)};text-decoration:underline;">${esc(b.unsubLabel)}</a>` : '';
    const inner = `<div style="font-family:Arial,Helvetica,sans-serif;font-size:${+b.size}px;line-height:1.7;color:${attr(b.color)};">${fmt(b.text, s)}${b.text && unsub ? '<br>' : ''}${unsub}</div>`;
    return b.topLine
      ? `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0"><tr><td style="border-top:1px solid #eeeeee;font-size:0;line-height:0;">&nbsp;</td></tr></table>` + wrap(b, s, inner, b.align)
      : wrap(b, s, inner, b.align);
  },
  coupon: (b, s) => wrap(b, s, `<table role="presentation" cellpadding="0" cellspacing="0" border="0" style="margin:0 auto;border-collapse:separate;"><tr><td align="center" style="border:2px dashed ${attr(b.border)};background:${attr(b.boxBg)};border-radius:12px;padding:14px 28px;font-family:${s.font};">
      ${b.label ? `<div style="font-size:13px;color:#555555;margin-bottom:4px;">${fmt(b.label, s)}</div>` : ''}
      <div style="font-family:'Courier New',Courier,monospace;font-size:26px;font-weight:bold;letter-spacing:3px;color:${attr(b.codeColor)};">${esc(b.code)}</div>
      ${b.note ? `<div style="font-size:12px;color:#777777;margin-top:4px;">${fmt(b.note, s)}</div>` : ''}
    </td></tr></table>`, 'center'),
  icons(b, s) {
    const size = +b.size || 28, gap = +b.gap || 0;
    const items = [1, 2, 3, 4, 5].map((n) => ({ src: b[`i${n}src`], href: b[`i${n}href`], alt: b[`i${n}alt`] })).filter((x) => x.src);
    if (!items.length) return wrap(b, s, '<div style="font-family:Arial;font-size:13px;color:#888;text-align:center;">Add icon image URLs</div>', b.align);
    const cells = items.map((x, i) => {
      const img = `<img src="${attr(safeUrl(x.src))}" width="${size}" height="${size}" alt="${attr(x.alt || '')}" style="display:block;width:${size}px;height:${size}px;border:0;">`;
      return `<td style="padding:0 ${i < items.length - 1 ? gap : 0}px 0 0;">${x.href ? `<a href="${attr(safeUrl(x.href))}" target="_blank" style="display:block;">${img}</a>` : img}</td>`;
    }).join('');
    const margin = b.align === 'center' ? 'margin:0 auto;' : b.align === 'right' ? 'margin-left:auto;' : '';
    return wrap(b, s, `<table role="presentation" cellpadding="0" cellspacing="0" border="0" style="${margin}"><tr>${cells}</tr></table>`, b.align);
  },
  columns2: (b, s) => columnsRender(b, s, 2),
  columns3: (b, s) => columnsRender(b, s, 3),
  imageText(b, s) {
    const iw = Math.max(15, Math.min(70, +b.imgWidth || 40));
    const tw = 100 - iw;
    const full = (+s.width || 600) - 2 * (+b.px || 0);
    const imgPx = Math.round((full * iw) / 100);
    const img = b.src
      ? `<img src="${attr(safeUrl(b.src))}" width="${imgPx}" alt="${attr(b.alt)}" style="display:block;width:100%;max-width:${imgPx}px;height:auto;border:0;border-radius:10px;">`
      : '<div style="background:#f1f3f2;border:2px dashed #c9d1cd;color:#7c8984;font-family:Arial;font-size:13px;padding:40px 6px;text-align:center;border-radius:10px;">Image URL</div>';
    const bg = b.btnBg || s.accent;
    const btn = b.btnText ? `<table role="presentation" cellpadding="0" cellspacing="0" border="0" style="margin-top:12px;border-collapse:separate;"><tr><td bgcolor="${attr(bg)}" style="border-radius:8px;background:${attr(bg)};"><a href="${attr(safeUrl(b.btnUrl) || '#')}" target="_blank" style="display:inline-block;padding:10px 20px;font-family:${s.font};font-size:15px;font-weight:bold;color:${attr(b.btnColor)};text-decoration:none;">${esc(b.btnText)}</a></td></tr></table>` : '';
    const textCell = `<td class="col" width="${tw}%" valign="middle" style="padding:8px 12px;font-family:${s.font};">
      ${b.title ? `<div style="font-size:20px;font-weight:bold;color:${attr(b.titleColor)};line-height:1.3;">${fmt(b.title, s)}</div>` : ''}
      ${b.text ? `<div style="font-size:15px;color:${attr(b.textColor)};line-height:1.6;padding-top:6px;">${fmt(b.text, s)}</div>` : ''}${btn}</td>`;
    const imgCell = `<td class="col" width="${iw}%" valign="middle" style="padding:8px 12px;">${img}</td>`;
    return wrap(b, s, `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0"><tr>${b.side === 'right' ? textCell + imgCell : imgCell + textCell}</tr></table>`);
  },
  html: (b, s) => wrap(b, s, String(b.code || '')),
};

function columnsRender(b, s, count) {
  const w = Math.floor(100 / count);
  const bg = b.btnBg || s.accent;
  const cell = (n) => {
    const img = b[`c${n}img`] ? `<img src="${attr(safeUrl(b[`c${n}img`]))}" alt="" style="display:block;width:100%;max-width:100%;height:auto;border:0;border-radius:8px;margin:0 0 10px;">` : '';
    const btn = b[`c${n}btn`] ? `<table role="presentation" cellpadding="0" cellspacing="0" border="0" style="margin:10px ${b.textAlign === 'center' ? 'auto' : '0'} 0;border-collapse:separate;"><tr><td bgcolor="${attr(bg)}" style="border-radius:8px;background:${attr(bg)};"><a href="${attr(safeUrl(b[`c${n}url`]) || '#')}" target="_blank" style="display:inline-block;padding:8px 16px;font-family:${s.font};font-size:14px;font-weight:bold;color:#ffffff;text-decoration:none;">${esc(b[`c${n}btn`])}</a></td></tr></table>` : '';
    return `<td class="col" width="${w}%" valign="top" style="padding:6px;"><table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="border-collapse:separate;background:${attr(b.colBg)};border-radius:${+b.colRadius || 0}px;"><tr><td align="${attr(b.textAlign || 'center')}" style="padding:16px 14px;font-family:${s.font};text-align:${attr(b.textAlign || 'center')};">
      ${img}${b[`c${n}title`] ? `<div style="font-size:18px;font-weight:bold;color:${attr(b.titleColor)};line-height:1.3;">${fmt(b[`c${n}title`], s)}</div>` : ''}
      ${b[`c${n}text`] ? `<div style="font-size:14px;color:${attr(b.textColor)};line-height:1.55;padding-top:4px;">${fmt(b[`c${n}text`], s)}</div>` : ''}${btn}
    </td></tr></table></td>`;
  };
  return wrap(b, s, `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0"><tr>${Array.from({ length: count }, (_, i) => cell(i + 1)).join('')}</tr></table>`);
}

export const IF_OPS = [['eq', 'is'], ['ne', 'is not'], ['contains', 'contains'], ['notempty', 'has any value'], ['empty', 'is empty']];
export const hasCondition = (b) => !!(b.ifVar && b.ifOp);

export function renderBlock(b, settings, { markers = true } = {}) {
  const s = { ...DEFAULT_SETTINGS, ...settings };
  const fn = R[b.type];
  const html = fn ? fn(b, s) : '';
  if (markers && hasCondition(b)) return `<!--vm-if:${String(b.ifVar).replace(/[^\w.-]/g, '')}:${b.ifOp}:${encodeURIComponent(b.ifVal || '')}-->${html}<!--vm-endif-->`;
  return html;
}

export function renderEmail(design, title = 'Email') {
  const s = { ...DEFAULT_SETTINGS, ...(design?.settings || {}) };
  const W = +s.width || 600;
  const body = (design?.blocks || []).map((b) => renderBlock(b, s)).join('\n');
  return `<!DOCTYPE html>
<html lang="bn">
<head>
<meta charset="UTF-8">
<meta name="viewport" content="width=device-width, initial-scale=1.0">
<meta name="x-apple-disable-message-reformatting">
<title>${esc(title)}</title>
<style>
  @media only screen and (max-width:${W + 20}px) {
    .container { width:100% !important; }
    .col { display:block !important; width:100% !important; box-sizing:border-box; }
    .px { padding-left:20px !important; padding-right:20px !important; }
  }
</style>
</head>
<body style="margin:0;padding:0;background:${attr(s.bg)};">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" bgcolor="${attr(s.bg)}" style="background:${attr(s.bg)};">
  <tr>
    <td align="center" style="padding:24px 12px;">
      <table role="presentation" class="container" width="${W}" cellpadding="0" cellspacing="0" border="0" bgcolor="${attr(s.contentBg)}" style="width:${W}px;max-width:${W}px;background:${attr(s.contentBg)};border-radius:${+s.radius}px;overflow:hidden;">
        <tr><td style="padding:0;">
${body}
        </td></tr>
      </table>
    </td>
  </tr>
</table>
</body>
</html>`;
}

/** Warnings specific to the visual design (added to the normal checks). */
export function designWarnings(design) {
  const out = [];
  for (const b of design?.blocks || []) {
    if (b.type === 'image' && !b.src) out.push({ level: 'error', msg: 'An Image block has no URL yet — add an https:// image link or remove the block.' });
    if (b.type === 'button' && /example\.com/i.test(b.url || '')) out.push({ level: 'warn', msg: `Button “${b.text}” still points to example.com — set your real link.` });
  }
  return out;
}

// ---------- starter layouts ----------
const B = newBlock;
export const LAYOUTS = {
  winback: {
    name: 'Win-back offer', desc: 'Discount to bring back expired Premium users',
    subject: '{{name|বন্ধু}}, Premium-এ ফিরে এসো — আজ ৬০% ছাড়',
    preheader: 'তুমি চলে যাওয়ার পর Vocabo-তে অনেক নতুন কিছু যোগ হয়েছে।',
    blocks: () => [
      B('logo'),
      B('banner', { text: 'Limited time offer' }),
      B('heading', { text: '{{name|বন্ধু}}, Premium-এ ফিরে এসো', align: 'center', size: 24, pt: 26 }),
      B('offer'),
      B('text', { text: 'তোমার Premium-এর মেয়াদ শেষ হয়ে গেছে, কিন্তু তোমার English শেখা থামানোর দরকার নেই। তুমি চলে যাওয়ার পর Vocabo-তে অনেক কিছু নতুন যোগ হয়েছে। আজ আবার Premium নিলে পাচ্ছ ৬০% ছাড়।', align: 'center', size: 17, color: '#222222', px: 40 }),
      B('button', { text: '৬০% ছাড়ে Premium নিন →', pt: 22, pb: 32 }),
      B('footer', { text: "You're receiving this because you had a Vocabo Premium account." }),
    ],
  },
  weekly: {
    name: 'Weekly words', desc: 'Newsletter with word cards and a practice button',
    subject: '{{name|বন্ধু}}, এই সপ্তাহের ৪টা নতুন শব্দ',
    preheader: 'প্রতিদিন মাত্র ৫ মিনিটে নতুন শব্দ শেখো।',
    blocks: () => [
      B('logo'),
      B('image', { src: '', alt: 'Vocabo Weekly' }),
      B('heading', { text: 'হ্যালো {{name|বন্ধু}} 👋', pt: 26 }),
      B('text', { text: 'এই সপ্তাহে তোমার জন্য বাছাই করা ৪টা কাজের শব্দ। প্রতিদিন মাত্র ৫ মিনিট দিলেই মনে থাকবে।' }),
      B('columns'),
      B('columns', { lTitle: 'Diligent', lSub: '/ˈdɪlɪdʒənt/ · adjective', lText: 'পরিশ্রমী, মন দিয়ে কাজ করে এমন', lBg: '#fff3ea', lColor: '#d9581a', rTitle: 'Meticulous', rSub: '/məˈtɪkjələs/ · adjective', rText: 'খুঁটিনাটি বিষয়ে অত্যন্ত যত্নশীল', rBg: '#e8f4ee', rColor: '#06703f' }),
      B('callout'),
      B('button', { text: 'আজকের Practice শুরু করো →', pt: 24, pb: 28 }),
      B('footer'),
    ],
  },
  announcement: {
    name: 'Announcement', desc: 'New feature / update with a hero banner',
    subject: 'নতুন ফিচার এসেছে Vocabo-তে 🎉',
    preheader: 'এখন থেকে তুমি আরও সহজে শিখতে পারবে।',
    blocks: () => [
      B('logo'),
      B('banner', { text: '🎉 নতুন ফিচার', size: 26, pt: 30, pb: 30 }),
      B('heading', { text: 'Speaking Practice এখন Vocabo-তে', align: 'center', pt: 28 }),
      B('text', { text: 'প্রতিদিন ২ মিনিট কথা বলো, AI তোমার উচ্চারণ ঠিক করে দেবে। আজই চেষ্টা করে দেখো।', align: 'center', px: 44 }),
      B('button', { text: 'চেষ্টা করে দেখো →' }),
      B('divider', { pt: 8, pb: 8 }),
      B('text', { text: '**আর কী নতুন?**\n• ১০০০+ নতুন শব্দ\n• Daily streak reminder\n• Dark mode', size: 15 }),
      B('footer'),
    ],
  },
  blank: {
    name: 'Blank', desc: 'Logo, text and footer — build your own',
    subject: '', preheader: '',
    blocks: () => [B('logo'), B('text', { pt: 16, pb: 16 }), B('footer')],
  },
};

export function designFromLayout(key) {
  const L = LAYOUTS[key] || LAYOUTS.blank;
  return { settings: { ...DEFAULT_SETTINGS }, blocks: L.blocks() };
}
