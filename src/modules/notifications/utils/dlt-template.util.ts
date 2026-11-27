import { NotificationErrorCodes } from '../../../common/constants/error-codes.js';
import { AppError } from '../../../common/errors/app.error.js';

/** SMS in India only via DLT-approved templates; dlt_template_id is mandatory for the SMS channel. */
export function assertSmsTemplateHasDltId(channel: string, dltTemplateId?: string | null): void {
  if (channel === 'SMS' && !dltTemplateId) {
    throw AppError.badRequest(
      NotificationErrorCodes.TEMPLATE_MISSING_DLT_ID,
      'SMS templates require a DLT template id',
    );
  }
}
