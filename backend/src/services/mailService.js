// Sends Sentinel's account emails (password reset) through a Gmail account.
// Needs EMAIL_USER and EMAIL_PASS (a Google "app password", not the normal password) in backend/.env.
const nodemailer = require('nodemailer');

const PLACEHOLDER = /your|example|placeholder|here|xxx/i;
const user = () => (process.env.EMAIL_USER || '').trim();
const pass = () => (process.env.EMAIL_PASS || '').replace(/\s/g, ''); // Google shows it with spaces

exports.isReady = () => Boolean(user() && pass()) && !PLACEHOLDER.test(user()) && !PLACEHOLDER.test(pass());

const escapeHtml = (s) => String(s).replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);

const send = (to, subject, text, html) =>
  nodemailer
    .createTransport({
      service: 'gmail',
      auth: { user: user(), pass: pass() },
      connectionTimeout: 15000,
      socketTimeout: 20000,
    })
    .sendMail({ from: `"Sentinel AI" <${user()}>`, to, subject, text, html });

const layout = (title, body) => `
  <div style="font-family:Arial,sans-serif;max-width:560px;margin:0 auto;padding:24px;color:#1f2937">
    <h2 style="color:#0e7490;margin:0 0 16px">${title}</h2>
    ${body}
    <p style="color:#6b7280;font-size:12px;margin-top:28px">Sentinel AI will never ask for your password by email.</p>
  </div>`;

exports.sendResetLink = (account, link) =>
  send(
    account.email,
    'Reset your Sentinel AI password',
    `Hello ${account.name},\n\nOpen this link to choose a new password. It works once and expires in 1 hour:\n${link}\n\nIf you didn't ask for this, ignore this email. Your password stays the same.`,
    layout('Reset your password', `
      <p>Hello ${escapeHtml(account.name)},</p>
      <p>Use the button below to choose a new password. It works once and expires in 1 hour.</p>
      <p style="margin:26px 0"><a href="${link}" style="background:#0e7490;color:#fff;padding:12px 26px;border-radius:8px;text-decoration:none;font-weight:bold">Reset password</a></p>
      <p style="font-size:13px;color:#4b5563">Button not working? Copy this link:<br>${link}</p>
      <p>If you didn't ask for this, ignore this email. Your password stays the same.</p>`)
  );

exports.sendPasswordChanged = (account) =>
  send(
    account.email,
    'Your Sentinel AI password was changed',
    `Hello ${account.name},\n\nYour password was just reset and every device was signed out.\n\nIf this wasn't you, use "Forgot password?" on the login page straight away.`,
    layout('Your password was changed', `
      <p>Hello ${escapeHtml(account.name)},</p>
      <p>Your password was just reset and every device was signed out.</p>
      <p>If this wasn't you, use "Forgot password?" on the login page straight away.</p>`)
  );
