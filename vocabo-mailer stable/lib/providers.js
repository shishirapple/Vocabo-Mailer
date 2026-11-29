// SMTP presets. Host can be a function of the email address (cPanel uses mail.<domain>).
export const PROVIDERS = {
  cpanel: {
    name: 'cPanel / your domain', short: 'cPanel', icon: 'server',
    host: (email) => (email.includes('@') ? 'mail.' + email.split('@')[1] : ''), port: 465, secure: 'ssl', daily: 300, hourly: 100,
    userHint: 'Your full email address',
    help: 'cPanel → Email Accounts → <b>Connect Devices</b> shows the outgoing server and port. Run <b>Email Deliverability → Repair</b> first so SPF/DKIM are set. Ask your host about the hourly sending limit.',
  },
  hostinger: {
    name: 'Hostinger', short: 'Hostinger', icon: 'server', host: 'smtp.hostinger.com', port: 465, secure: 'ssl', daily: 300, hourly: 100,
    userHint: 'Your full email address',
    help: 'hPanel → Emails → your mailbox. Use the mailbox password. Make sure the DNS records (SPF, DKIM) shown in hPanel are active.',
  },
  zoho: {
    name: 'Zoho Mail', short: 'Zoho', icon: 'mail', host: 'smtppro.zoho.com', port: 465, secure: 'ssl', daily: 300, hourly: 100,
    userHint: 'Your full email address',
    help: 'SMTP needs a <b>paid</b> Zoho plan (the Forever Free plan has no SMTP). Domain accounts use <code class="k">smtppro.zoho.com</code>, personal @zoho.com accounts use <code class="k">smtp.zoho.com</code>; in India/EU data centres use <code class="k">.in</code> / <code class="k">.eu</code>. With 2FA, create an app-specific password.',
  },
  brevo: {
    name: 'Brevo (300/day free)', short: 'Brevo', icon: 'zap', host: 'smtp-relay.brevo.com', port: 587, secure: 'starttls', daily: 300, hourly: 300,
    userHint: 'Your Brevo SMTP login (looks like xxxx@smtp-brevo.com)',
    help: 'Brevo → <b>SMTP & API</b> → SMTP tab: copy the <b>Login</b> and create an <b>SMTP key</b> (that is the password). Add and authenticate your domain under <b>Senders, Domains & IPs</b>, and use a From address on that domain.',
  },
  gmail: {
    name: 'Another Gmail (App Password)', short: 'Gmail', icon: 'mail', host: 'smtp.gmail.com', port: 465, secure: 'ssl', daily: 400, hourly: 100,
    userHint: 'The Gmail address',
    help: 'Turn on <b>2-Step Verification</b> on that Google account, then open <b>myaccount.google.com/apppasswords</b>, create an app password named “Vocabo Mailer” and paste the 16 letters here. Gmail allows about 500 emails a day.',
  },
  custom: {
    name: 'Other SMTP server', short: 'SMTP', icon: 'settings', host: '', port: 465, secure: 'ssl', daily: 300, hourly: 100,
    userHint: 'Usually your full email address',
    help: 'Any provider with SMTP works (Mailjet, SMTP2GO, your own server…). Use port 465 with SSL or 587 with STARTTLS — port 25 is blocked on Cloudflare.',
  },
};

export const presetHost = (provider, email) => {
  const p = PROVIDERS[provider] || PROVIDERS.custom;
  return typeof p.host === 'function' ? p.host(email || '') : p.host;
};
