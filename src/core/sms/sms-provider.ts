/**
 * The one shape callers depend on — never a concrete provider directly.
 * Messages carry secrets (OTPs, links): a provider must never log the text
 * above debug level.
 */
export interface SmsProvider {
  /**
   * `phoneNumber` is E.164 (e.g. "+919876543210"); `message` is the final
   * text. Resolves with the provider's message id (matched by its delivery
   * status webhook) or null; throws when the provider refused the message.
   * `options` carries provider metadata such as the DLT template id.
   */
  send(
    phoneNumber: string,
    message: string,
    options?: SmsSendOptions,
  ): Promise<SmsSendResult>;
}

export interface SmsSendOptions {
  /**
   * India DLT: the 19-digit id of the registered template the text follows.
   * Providers that support it send it with the message; others ignore it.
   */
  dltTemplateId?: string | null;
}

export interface SmsSendResult {
  messageId: string | null;
}
