export interface MailMessage {
  to: string;
  subject: string;
  text: string;
}

/** The one shape callers depend on — never a concrete provider directly. */
export interface MailProvider {
  send(message: MailMessage): Promise<void>;
}
