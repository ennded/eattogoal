import { Schema, model, type Document, type Types } from 'mongoose';

/**
 * One row per valid MOBILE refresh token. Web (cookie) refresh tokens are stateless and have no row.
 * A mobile refresh token is single-use: refreshing deletes its row and creates a new one.
 * If a token's row is missing, the token was already used or revoked (reuse).
 */
export interface IRefreshSession extends Document {
  userId: Types.ObjectId;
  jti: string;
  createdAt: Date;
  expiresAt: Date;
}

const refreshSessionSchema = new Schema<IRefreshSession>({
  userId: { type: Schema.Types.ObjectId, ref: 'User', required: true, index: true },
  jti: { type: String, required: true, unique: true },
  createdAt: { type: Date, default: () => new Date(), required: true },
  expiresAt: { type: Date, required: true },
});

// MongoDB TTL index: removes the row when the token has expired anyway.
refreshSessionSchema.index({ expiresAt: 1 }, { expireAfterSeconds: 0 });

export const RefreshSessionModel = model<IRefreshSession>('RefreshSession', refreshSessionSchema);
