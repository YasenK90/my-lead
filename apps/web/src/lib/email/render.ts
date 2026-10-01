import { TOKEN_PATTERN } from "@/lib/copy/template";

export type SendTokenValues = { unsubscribeUrl: string; unsubscribeToken: string };
export type IdentityFooter = { name: string; address: string };

/** Resolves the reserved send-time tokens (left literal by copy generation) and
 * appends the CAN-SPAM identity footer + unsubscribe line to the body. */
export function renderForSend(
  subject: string,
  body: string,
  tokens: SendTokenValues,
  footer: IdentityFooter,
): { subject: string; body: string } {
  const values: Record<string, string> = {
    unsubscribe_url: tokens.unsubscribeUrl,
    unsubscribe_token: tokens.unsubscribeToken,
  };
  const replace = (text: string): string =>
    text.replace(TOKEN_PATTERN, (raw, name: string) =>
      Object.hasOwn(values, name) ? values[name] : raw,
    );

  const footerLines: string[] = [];
  if (footer.name) footerLines.push(footer.name);
  if (footer.address) footerLines.push(footer.address);
  if (tokens.unsubscribeUrl) footerLines.push(`Unsubscribe: ${tokens.unsubscribeUrl}`);
  const footerBlock =
    footerLines.length > 0 ? `\n\n--\n${footerLines.join("\n")}` : "";

  return { subject: replace(subject), body: `${replace(body)}${footerBlock}` };
}
