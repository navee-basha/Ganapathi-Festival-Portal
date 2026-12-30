import { config } from '../config.js';
import { ApiError } from './errors.js';

/** Add a real SMS company by implementing this and returning it from getSms(). */
export interface SmsService { sendCode(mobile: string, code: string): Promise<void> }

// Demo: the code is shown on screen, so nothing is sent. The code is never logged.
const demoSms: SmsService = { async sendCode() {} };

export function getSms(): SmsService {
  if (config.DEMO_MODE) return demoSms;
  throw new ApiError(503, 'SMS_NOT_CONFIGURED');
}
