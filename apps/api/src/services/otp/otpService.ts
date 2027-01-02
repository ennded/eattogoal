import { ApiError } from '../../middleware/errorHandler.js';
import { OtpModel, OtpQuotaModel, OtpSendModel, type OtpPurpose } from '../../models/Otp.js';
import {
  OTP_MAX_ATTEMPTS,
  OTP_MAX_SENDS,
  OTP_RESEND_COOLDOWN_MS,
  OTP_SENDS_WINDOW_MS,
  OTP_TTL_MS,
  generateOtp,
  hashOtp,
} from '../../routes/auth/otpUtils.js';
import type { SmsProvider } from '../sms/SmsProvider.js';

interface Options {
  secret: string;
  smsProvider: SmsProvider;
  /** NODE_ENV. Only used to decide if the dev-only devOtp may be returned. Missing means never. */
  nodeEnv?: 'development' | 'test' | 'production';
  /** DEV_OTP_IN_RESPONSE. Missing means never. */
  devOtpInResponse?: boolean;
}

/** Missing service: PHONE_LOGIN_ENABLED is not true, so no SMS can be sent. */
export function otpOrRefuse(otp: OtpService | undefined): OtpService {
  if (!otp) throw new ApiError(403, 'PHONE_LOGIN_OFF', 'Phone login is not available. Please use Google.');
  return otp;
}

const isDuplicate = (err: unknown) => (err as { code?: number }).code === 11000;

/** One-time codes by SMS, for login and for delete account. The limits count both together. */
export class OtpService {
  constructor(private readonly options: Options) {}

  /** Sends a code, or throws 429: one a minute and a few an hour for each phone number. */
  async send(phone: string, purpose: OtpPurpose, message: (code: string) => string) {
    const { secret, smsProvider, nodeEnv, devOtpInResponse } = this.options;
    const waitMs = await reserveSend(phone);
    if (waitMs > 0) {
      const retryAfterSeconds = Math.ceil(waitMs / 1000);
      throw new ApiError(429, 'TOO_MANY_REQUESTS', `Please wait ${retryAfterSeconds} seconds before asking for a new code`, { retryAfterSeconds });
    }

    const code = generateOtp();
    let counted = false;
    try {
      await this.countSend(phone);
      counted = true;
      await OtpModel.deleteMany({ phone, purpose });
      const now = Date.now();
      await OtpModel.create({ phone, purpose, codeHash: hashOtp(code, secret), attempts: 0, expiresAt: new Date(now + OTP_TTL_MS), createdAt: new Date(now) });
      await smsProvider.send(phone, message(code));
    } catch (err) {
      // Nothing reached the user, so they may try again at once.
      await releaseSend(phone);
      if (counted) await OtpQuotaModel.updateOne({ _id: this.quotaId(phone) }, { $inc: { count: -1 } });
      throw err;
    }

    // DEV ONLY: a provider that only prints the code (no real SMS) may also hand it back,
    // and only when NODE_ENV is "development" and DEV_OTP_IN_RESPONSE is true. Any other case: the code is never in the response.
    const revealOtp = devOtpInResponse === true && nodeEnv === 'development' && smsProvider.exposesOtpInDev === true;
    const sent = { message: 'OTP sent', resendInSeconds: OTP_RESEND_COOLDOWN_MS / 1000 };
    return revealOtp ? { ...sent, devOtp: code } : sent;
  }

  /** Spends the code, or throws. Each try is counted in one database step, so many tries at once cannot pass the limit. */
  async verify(phone: string, purpose: OtpPurpose, code: string): Promise<void> {
    const otp = await OtpModel.findOneAndUpdate(
      { phone, purpose, attempts: { $lt: OTP_MAX_ATTEMPTS }, expiresAt: { $gte: new Date() } },
      { $inc: { attempts: 1 } },
      { returnDocument: 'after' },
    ).lean();
    if (!otp) {
      const old = await OtpModel.findOneAndDelete({ phone, purpose }).lean();
      if (old && old.expiresAt >= new Date()) {
        throw new ApiError(400, 'OTP_MAX_ATTEMPTS', 'Too many wrong attempts. Please request a new OTP.');
      }
      throw new ApiError(400, 'OTP_EXPIRED', 'OTP not found or expired. Please request a new one.');
    }
    if (hashOtp(code, this.options.secret) !== otp.codeHash) {
      const remaining = OTP_MAX_ATTEMPTS - otp.attempts;
      throw new ApiError(400, 'OTP_WRONG', `Wrong OTP. ${remaining} attempt${remaining === 1 ? '' : 's'} remaining.`);
    }
    // Used once, also when it is sent twice at the same moment.
    if ((await OtpModel.deleteOne({ _id: otp._id })).deletedCount !== 1) {
      throw new ApiError(400, 'OTP_EXPIRED', 'OTP not found or expired. Please request a new one.');
    }
    // The right code was typed, so the next login (for example after Log out) need not wait.
    await releaseSend(phone);
  }

  private quotaId = (phone: string) => hashOtp(`quota:${phone}`, this.options.secret);

  /** Counts this send in the hour that began with the first one. */
  private async countSend(phone: string): Promise<void> {
    const now = new Date();
    const running = { $gt: ['$expiresAt', now] };
    const count = () =>
      OtpQuotaModel.findOneAndUpdate(
        { _id: this.quotaId(phone) },
        [
          {
            $set: {
              count: { $cond: [running, { $add: ['$count', 1] }, 1] },
              expiresAt: { $cond: [running, '$expiresAt', new Date(now.getTime() + OTP_SENDS_WINDOW_MS)] },
            },
          },
        ],
        { upsert: true, returnDocument: 'after', updatePipeline: true },
      ).lean();
    const quota = await count().catch((err: unknown) => {
      // Two first sends at once: the row is there now.
      if (isDuplicate(err)) return count();
      throw err;
    });
    if (quota!.count <= OTP_MAX_SENDS) return;
    const retryAfterSeconds = Math.max(1, Math.ceil((quota!.expiresAt.getTime() - now.getTime()) / 1000));
    const minutes = Math.ceil(retryAfterSeconds / 60);
    // RATE_LIMITED, not TOO_MANY_REQUESTS: the app then knows that no code is on its way.
    throw new ApiError(429, 'RATE_LIMITED', `Too many codes were sent to this number. Try again in ${minutes} minute${minutes === 1 ? '' : 's'}.`, {
      retryAfterSeconds,
    });
  }
}

/**
 * Takes the one send allowed per phone in 60 seconds. Returns 0 when it was free, or how long to wait (ms).
 * One database step, so two requests at once cannot both send. It does not depend on the code itself, which is
 * deleted after too many wrong tries.
 */
async function reserveSend(phone: string): Promise<number> {
  const now = Date.now();
  const nextAllowedAt = new Date(now + OTP_RESEND_COOLDOWN_MS);
  try {
    await OtpSendModel.updateOne({ _id: { $eq: phone }, nextAllowedAt: { $lte: new Date(now) } }, { $set: { nextAllowedAt } }, { upsert: true });
    return 0;
  } catch (err) {
    // Duplicate _id: a row for this phone exists and its time is not over.
    if (!isDuplicate(err)) throw err;
    const row = await OtpSendModel.findOne({ _id: { $eq: phone } }).lean();
    return Math.max(1, (row?.nextAllowedAt.getTime() ?? now) - now);
  }
}

async function releaseSend(phone: string): Promise<void> {
  await OtpSendModel.deleteOne({ _id: { $eq: phone } });
}
