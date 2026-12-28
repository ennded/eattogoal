import { Schema, model, type Types } from 'mongoose';

/** One started "delete my account with Google". Used once, and gone after 5 minutes. */
export interface DeletionChallengeDocument {
  /** SHA-256 of the nonce, never the nonce itself. */
  _id: string;
  /** The signed-in user who asked in the app. Missing: asked on the public web page. */
  userId?: Types.ObjectId;
  expiresAt: Date;
}

const deletionChallengeSchema = new Schema<DeletionChallengeDocument>({
  _id: { type: String, required: true },
  userId: { type: Schema.Types.ObjectId, ref: 'User', index: true },
  expiresAt: { type: Date, required: true, expires: 0 },
});

export const DeletionChallengeModel = model<DeletionChallengeDocument>('DeletionChallenge', deletionChallengeSchema);
