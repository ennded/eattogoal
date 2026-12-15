import { Schema, model, type Document } from 'mongoose';

export interface IOtp extends Document {
  phone: string;
  codeHash: string;
  attempts: number;
  expiresAt: Date;
  createdAt: Date;
}

const otpSchema = new Schema<IOtp>({
  phone: { type: String, required: true, index: true },
  codeHash: { type: String, required: true },
  attempts: { type: Number, default: 0, required: true },
  expiresAt: { type: Date, required: true },
  createdAt: { type: Date, default: () => new Date(), required: true },
});

// MongoDB TTL index: removes document when expiresAt is reached
otpSchema.index({ expiresAt: 1 }, { expireAfterSeconds: 0 });

export const OtpModel = model<IOtp>('Otp', otpSchema);
