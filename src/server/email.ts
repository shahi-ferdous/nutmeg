import "server-only";
import nodemailer, { type Transporter } from "nodemailer";
import { env, isEmailConfigured } from "./env";

let transporter: Transporter | null = null;

function getTransporter(): Transporter | null {
  if (!isEmailConfigured) return null;
  if (!transporter) {
    transporter = nodemailer.createTransport({
      host: env.SMTP_HOST,
      port: env.SMTP_PORT,
      secure: env.SMTP_PORT === 465,
      auth: env.SMTP_USER
        ? { user: env.SMTP_USER, pass: env.SMTP_PASSWORD }
        : undefined,
    });
  }
  return transporter;
}

type SendEmailInput = {
  to: string;
  subject: string;
  text: string;
  html?: string;
};

export async function sendEmail({
  to,
  subject,
  text,
  html,
}: SendEmailInput): Promise<void> {
  const mailer = getTransporter();
  if (!mailer) {
    console.info(
      `\n[email:disabled] SMTP is not configured — logging message instead.\n  to: ${to}\n  subject: ${subject}\n  ${text}\n`,
    );
    return;
  }
  await mailer.sendMail({
    from: env.EMAIL_FROM,
    to,
    subject,
    text,
    html: html ?? text,
  });
}
