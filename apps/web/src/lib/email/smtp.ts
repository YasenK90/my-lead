import nodemailer from "nodemailer";

export type MailInput = {
  from: string;
  to: string;
  subject: string;
  text: string;
  messageId: string;
};

export type SendMailFn = (mail: MailInput) => Promise<void>;

export function createSmtpSender(smtp: {
  host: string;
  port: number;
  user: string;
  pass: string;
}): SendMailFn {
  const transport = nodemailer.createTransport({
    host: smtp.host,
    port: smtp.port,
    secure: smtp.port === 465,
    auth: smtp.user ? { user: smtp.user, pass: smtp.pass } : undefined,
  });
  return async (mail) => {
    await transport.sendMail({ ...mail });
  };
}
