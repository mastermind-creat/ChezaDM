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

function escapeHtml(raw: string): string {
  return raw
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function getEmailProviderConfig():
  | { kind: 'resend'; apiKey: string; from: string }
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
    return {
      kind: 'resend',
      apiKey: resendKey,
      from: configuredFrom || 'ChezaDM <onboarding@resend.dev>',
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
  recipientName: string;
  otp: string;
  expiresInMinutes: number;
}): Promise<void> {
  const provider = getEmailProviderConfig();
  if (!provider) {
    throw new EmailNotConfiguredError();
  }

  const cleanName = escapeHtml((params.recipientName || 'there').trim().slice(0, 60));
  const otp = params.otp.trim();
  const minutes = Math.max(1, Math.round(params.expiresInMinutes));
  const subject = 'Your ChezaDM password reset code';

  const text = [
    `Hi ${params.recipientName || 'there'},`,
    '',
    `Use this 6-digit verification code to reset your ChezaDM password:`,
    '',
    `    ${otp}`,
    '',
    `This code expires in ${minutes} minutes and can only be used once.`,
    'If you did not request a password reset, you can safely ignore this email.',
  ].join('\n');

  const html = `
    <div style="font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif; background-color: #f8fafc; padding: 32px 16px; color: #0f172a;">
      <div style="max-width: 460px; margin: 0 auto; background: #ffffff; border: 1px solid #e2e8f0; border-radius: 16px; padding: 28px;">
        <div style="font-size: 18px; font-weight: 800; color: #0f172a; margin-bottom: 6px;">ChezaDM</div>
        <h1 style="font-size: 20px; font-weight: 700; margin: 0 0 12px; color: #0f172a;">Reset your password</h1>
        <p style="font-size: 14px; line-height: 1.55; margin: 0 0 20px; color: #334155;">
          Hi ${cleanName}, enter the verification code below to set a new password for your ChezaDM account.
        </p>
        <div style="background: #f1f5f9; border: 1px solid #cbd5e1; border-radius: 12px; padding: 16px; text-align: center; margin-bottom: 20px;">
          <span style="font-family: ui-monospace, SFMono-Regular, Menlo, monospace; font-size: 30px; font-weight: 800; letter-spacing: 0.28em; color: #0f172a;">${escapeHtml(otp)}</span>
        </div>
        <p style="font-size: 13px; line-height: 1.5; margin: 0 0 8px; color: #475569;">
          This code expires in <strong>${minutes} minutes</strong> and can only be used once.
        </p>
        <p style="font-size: 12px; line-height: 1.5; margin: 0; color: #64748b;">
          If you didn&apos;t request a password reset, you can safely ignore this message.
        </p>
      </div>
    </div>
  `.trim();

  if (provider.kind === 'resend') {
    const response = await fetch('https://api.resend.com/emails', {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${provider.apiKey}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        from: provider.from,
        to: [params.toEmail],
        subject,
        html,
        text,
      }),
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
    to: params.toEmail,
    subject,
    text,
    html,
  });
}
