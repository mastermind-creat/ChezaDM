import nodemailer from 'nodemailer';

export class EmailNotConfiguredError extends Error {
  readonly code = 'EMAIL_NOT_CONFIGURED';
  constructor() {
    super(
      'Email delivery is not configured on this server. Set RESEND_API_KEY or SMTP_HOST, SMTP_USER, and SMTP_PASS in your environment.'
    );
    this.name = 'EmailNotConfiguredError';
  }
}

export interface OtpTemplateVariables {
  otp: string;
  expiry_minutes: string;
  username: string;
  app_url: string;
  email: string;
  year: string;
}

function escapeHtml(raw: string): string {
  return raw
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function sanitizeHttpUrl(raw?: string): string {
  const trimmed = (raw || '').trim();
  if (!trimmed) return 'https://chezadm.app';
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol === 'https:' || parsed.protocol === 'http:') {
      return parsed.origin;
    }
  } catch {
    // ignore invalid URL
  }
  return 'https://chezadm.app';
}

const CHEZADM_OTP_HTML_TEMPLATE = `<!DOCTYPE html>
<html lang="en">
  <head>
    <meta charset="utf-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1" />
    <meta http-equiv="X-UA-Compatible" content="IE=edge" />
    <meta name="x-apple-disable-message-reformatting" />
    <meta name="format-detection" content="telephone=no, date=no, address=no, email=no, url=no" />
    <meta name="color-scheme" content="light dark" />
    <meta name="supported-color-schemes" content="light dark" />
    <title>Your ChezaDM code</title>
    <style>
      body, table, td, a { -webkit-text-size-adjust: 100%; -ms-text-size-adjust: 100%; }
      table, td { mso-table-lspace: 0pt; mso-table-rspace: 0pt; }
      body { margin: 0 !important; padding: 0 !important; width: 100% !important; }
      a { text-decoration: none; }

      @media (prefers-color-scheme: dark) {
        .page   { background-color: #050A18 !important; }
        .card   { background-color: #0E1830 !important; }
        .ink    { color: #F1F5F9 !important; }
        .muted  { color: #9AA8BD !important; }
        .rule   { border-top-color: #1E2B45 !important; }
        .bubble { border: 1px solid #334155 !important; }
      }

      @media only screen and (max-width: 600px) {
        .shell { width: 100% !important; }
        .pad   { padding-left: 22px !important; padding-right: 22px !important; }
        .code  { font-size: 30px !important; letter-spacing: 5px !important; }
      }
    </style>
  </head>

  <body class="page" style="margin:0;padding:0;background-color:#F2F5FA;">
    <!-- Preheader: the preview text shown next to the subject in the inbox -->
    <div
      style="display:none;max-height:0;overflow:hidden;opacity:0;mso-hide:all;font-size:1px;line-height:1px;color:#F2F5FA;"
    >
      Your ChezaDM code is {{otp}}. It expires in {{expiry_minutes}} minutes.
      &nbsp;&zwnj;&nbsp;&zwnj;&nbsp;&zwnj;&nbsp;&zwnj;&nbsp;&zwnj;&nbsp;&zwnj;&nbsp;&zwnj;&nbsp;&zwnj;&nbsp;&zwnj;&nbsp;&zwnj;
      &nbsp;&zwnj;&nbsp;&zwnj;&nbsp;&zwnj;&nbsp;&zwnj;&nbsp;&zwnj;&nbsp;&zwnj;&nbsp;&zwnj;&nbsp;&zwnj;&nbsp;&zwnj;&nbsp;&zwnj;
    </div>

    <table
      role="presentation"
      width="100%"
      cellspacing="0"
      cellpadding="0"
      border="0"
      class="page"
      bgcolor="#F2F5FA"
      style="background-color:#F2F5FA;"
    >
      <tr>
        <td align="center" style="padding:28px 12px;">
          <table
            role="presentation"
            class="shell"
            width="560"
            cellspacing="0"
            cellpadding="0"
            border="0"
            style="width:560px;max-width:560px;"
          >
            <!-- Wordmark -->
            <tr>
              <td
                class="ink"
                style="padding:0 6px 14px 6px;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,Helvetica,Arial,sans-serif;font-size:21px;line-height:1.2;font-weight:800;letter-spacing:-0.4px;color:#0B1220;"
              >
                ChezaDM
              </td>
            </tr>

            <!-- Card -->
            <tr>
              <td class="card" bgcolor="#FFFFFF" style="background-color:#FFFFFF;border-radius:20px;">
                <table role="presentation" width="100%" cellspacing="0" cellpadding="0" border="0">
                  <tr>
                    <td class="pad" style="padding:34px 36px 4px 36px;">
                      <h1
                        class="ink"
                        style="margin:0 0 8px 0;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,Helvetica,Arial,sans-serif;font-size:23px;line-height:1.3;font-weight:700;color:#0B1220;"
                      >
                        Here's your code, {{username}}
                      </h1>
                      <p
                        class="muted"
                        style="margin:0;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,Helvetica,Arial,sans-serif;font-size:15px;line-height:1.6;color:#5B6577;"
                      >
                        Enter it in ChezaDM to continue.
                      </p>
                    </td>
                  </tr>

                  <!-- The code, shown as a received chat message -->
                  <tr>
                    <td class="pad" style="padding:22px 36px 4px 36px;">
                      <p
                        style="margin:0 0 6px 4px;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,Helvetica,Arial,sans-serif;font-size:13px;line-height:1.3;font-weight:600;color:#2D8CFF;"
                      >
                        ChezaDM
                      </p>
                      <table role="presentation" cellspacing="0" cellpadding="0" border="0">
                        <tr>
                          <td
                            class="bubble"
                            bgcolor="#1E293B"
                            style="background-color:#1E293B;border-radius:18px 18px 18px 4px;padding:18px 18px 18px 26px;"
                          >
                            <span
                              class="code"
                              style="font-family:'SF Mono',SFMono-Regular,Consolas,'Liberation Mono',Menlo,monospace;font-size:36px;line-height:1.1;font-weight:700;letter-spacing:8px;color:#FFFFFF;"
                              >{{otp}}</span
                            >
                          </td>
                        </tr>
                      </table>
                      <p
                        class="muted"
                        style="margin:10px 0 0 4px;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,Helvetica,Arial,sans-serif;font-size:13px;line-height:1.4;color:#5B6577;"
                      >
                        Expires in {{expiry_minutes}} minutes. Works once.
                      </p>
                    </td>
                  </tr>

                  <!-- Button -->
                  <tr>
                    <td class="pad" style="padding:26px 36px 6px 36px;">
                      <table role="presentation" cellspacing="0" cellpadding="0" border="0">
                        <tr>
                          <td bgcolor="#007BFF" style="background-color:#007BFF;border-radius:12px;">
                            <a
                              href="{{app_url}}"
                              target="_blank"
                              style="display:inline-block;padding:13px 26px;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,Helvetica,Arial,sans-serif;font-size:15px;line-height:1.2;font-weight:700;color:#FFFFFF;text-decoration:none;"
                              >Open ChezaDM</a
                            >
                          </td>
                        </tr>
                      </table>
                    </td>
                  </tr>

                  <!-- Safety note -->
                  <tr>
                    <td class="pad" style="padding:24px 36px 34px 36px;">
                      <table role="presentation" width="100%" cellspacing="0" cellpadding="0" border="0">
                        <tr>
                          <td
                            class="rule"
                            style="border-top:1px solid #E6EBF3;padding-top:18px;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,Helvetica,Arial,sans-serif;font-size:14px;line-height:1.6;color:#5B6577;"
                          >
                            <span class="ink" style="font-weight:700;color:#0B1220;">Don't share this code.</span>
                            <span class="muted" style="color:#5B6577;"
                              >ChezaDM will never ask you for it, not in a chat and not by phone.</span
                            >
                          </td>
                        </tr>
                      </table>
                    </td>
                  </tr>
                </table>
              </td>
            </tr>

            <!-- Footer -->
            <tr>
              <td
                class="muted"
                style="padding:20px 8px 0 8px;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,Helvetica,Arial,sans-serif;font-size:12px;line-height:1.7;color:#7B8699;"
              >
                You got this email because {{email}} was entered on ChezaDM. If that wasn't you, you can ignore it and
                nothing will change.<br />
                &copy; {{year}} ChezaDM
              </td>
            </tr>
          </table>
        </td>
      </tr>
    </table>
  </body>
</html>`;

export function renderOtpTemplateHtml(variables: OtpTemplateVariables): string {
  return CHEZADM_OTP_HTML_TEMPLATE.replace(/\{\{(otp|expiry_minutes|username|app_url|email|year)\}\}/g, (_, key: keyof OtpTemplateVariables) => {
    return escapeHtml(variables[key] ?? '');
  });
}

function getEmailProviderConfig():
  | { kind: 'resend'; apiKey: string; from: string; templateId?: string }
  | {
      kind: 'smtp';
      host: string;
      port: number;
      secure: boolean;
      user: string;
      pass: string;
      from: string;
    }
  | null {
  const resendKey = process.env.RESEND_API_KEY?.trim() || '';
  const configuredFrom =
    process.env.EMAIL_FROM?.trim() || process.env.SMTP_FROM?.trim() || '';

  if (resendKey) {
    const templateId = process.env.RESEND_TEMPLATE_ID?.trim() || '';
    return {
      kind: 'resend',
      apiKey: resendKey,
      from: configuredFrom || 'ChezaDM <onboarding@resend.dev>',
      ...(templateId ? { templateId } : {}),
    };
  }

  const smtpHost = process.env.SMTP_HOST?.trim() || '';
  if (smtpHost) {
    const portRaw = Number(process.env.SMTP_PORT || 587);
    const port = Number.isFinite(portRaw) && portRaw > 0 ? portRaw : 587;
    const secureEnv = (process.env.SMTP_SECURE || '').trim().toLowerCase();
    const secure = secureEnv === 'true' || secureEnv === '1' || port === 465;
    const user = process.env.SMTP_USER?.trim() || '';
    const pass = process.env.SMTP_PASS?.trim() || '';
    return {
      kind: 'smtp',
      host: smtpHost,
      port,
      secure,
      user,
      pass,
      from: configuredFrom || (user ? `ChezaDM <${user}>` : 'ChezaDM <no-reply@chezadm.app>'),
    };
  }

  return null;
}

export function isEmailDeliveryConfigured(): boolean {
  return getEmailProviderConfig() !== null;
}

export async function sendPasswordResetOtpEmail(params: {
  toEmail: string;
  recipientName?: string;
  username?: string;
  otp: string;
  expiresInMinutes: number;
  appUrl?: string;
}): Promise<void> {
  const provider = getEmailProviderConfig();
  if (!provider) {
    throw new EmailNotConfiguredError();
  }

  const cleanEmail = params.toEmail.trim();
  const cleanUsername = (params.username || params.recipientName || 'there').trim().slice(0, 60) || 'there';
  const cleanOtp = params.otp.trim();
  const minutes = String(Math.max(1, Math.round(params.expiresInMinutes)));
  const cleanAppUrl = sanitizeHttpUrl(params.appUrl);
  const currentYear = String(new Date().getUTCFullYear());

  const variables: OtpTemplateVariables = {
    otp: cleanOtp,
    expiry_minutes: minutes,
    username: cleanUsername,
    app_url: cleanAppUrl,
    email: cleanEmail,
    year: currentYear,
  };

  const subject = 'Your ChezaDM code';

  const text = [
    `Here's your code, ${cleanUsername}`,
    '',
    'Enter it in ChezaDM to continue:',
    '',
    `    ${cleanOtp}`,
    '',
    `Expires in ${minutes} minutes. Works once.`,
    `Open ChezaDM: ${cleanAppUrl}`,
    '',
    "Don't share this code. ChezaDM will never ask you for it, not in a chat and not by phone.",
    `You got this email because ${cleanEmail} was entered on ChezaDM. If that wasn't you, you can ignore it and nothing will change.`,
    `© ${currentYear} ChezaDM`,
  ].join('\n');

  const html = renderOtpTemplateHtml(variables);

  if (provider.kind === 'resend') {
    const payload = provider.templateId
      ? {
          from: provider.from,
          to: [cleanEmail],
          subject,
          template: {
            id: provider.templateId,
            variables,
          },
        }
      : {
          from: provider.from,
          to: [cleanEmail],
          subject,
          html,
          text,
        };

    const response = await fetch('https://api.resend.com/emails', {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${provider.apiKey}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify(payload),
    });

    if (!response.ok) {
      const errBody = await response.text().catch(() => '');
      throw new Error(
        `Email delivery provider returned ${response.status}${errBody ? `: ${errBody.slice(0, 180)}` : ''}`
      );
    }
    return;
  }

  const transporter = nodemailer.createTransport({
    host: provider.host,
    port: provider.port,
    secure: provider.secure,
    auth:
      provider.user && provider.pass
        ? { user: provider.user, pass: provider.pass }
        : undefined,
  });

  await transporter.sendMail({
    from: provider.from,
    to: cleanEmail,
    subject,
    text,
    html,
  });
}
