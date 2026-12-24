import { Schema, model, Types } from 'mongoose';

// Everything Instamart keeps. Tokens are encrypted (AES-256-GCM, INSTAMART_TOKEN_KEY). One-time codes and
// OAuth states are kept only as SHA-256 hashes. No address text, name or phone number is stored.
// Short-lived rows have a TTL index, so MongoDB deletes them after `expiresAt` even if nothing else does.

/** The client id Swiggy gave this app for one redirect URI (dynamic client registration). */
export interface InstamartRegistrationDocument {
  redirectUri: string;
  clientId: string;
}
const registrationSchema = new Schema<InstamartRegistrationDocument>(
  {
    redirectUri: { type: String, required: true, unique: true },
    clientId: { type: String, required: true },
  },
  { timestamps: true },
);
export const InstamartRegistrationModel = model<InstamartRegistrationDocument>(
  'InstamartRegistration',
  registrationSchema,
);

/** A started login: the OAuth state (hashed) belongs to the user who started it. Used once, 10 minutes. */
export interface InstamartAuthStateDocument {
  stateHash: string;
  userId: Types.ObjectId;
  codeVerifierEnc: string;
  clientId: string;
  redirectUri: string;
  expiresAt: Date;
}
const authStateSchema = new Schema<InstamartAuthStateDocument>({
  stateHash: { type: String, required: true, unique: true },
  userId: { type: Schema.Types.ObjectId, ref: 'User', required: true, index: true },
  codeVerifierEnc: { type: String, required: true },
  clientId: { type: String, required: true },
  redirectUri: { type: String, required: true },
  expiresAt: { type: Date, required: true, expires: 0 },
});
export const InstamartAuthStateModel = model<InstamartAuthStateDocument>(
  'InstamartAuthState',
  authStateSchema,
);

/**
 * Tokens from a finished Swiggy login that are not usable yet. They become a connection only when the same
 * logged-in user who started the login sends the one-time code (POST /instamart/connect/complete). 5 minutes.
 */
export interface InstamartPendingLinkDocument {
  completeCodeHash: string;
  userId: Types.ObjectId;
  clientId: string;
  accessTokenEnc: string;
  refreshTokenEnc: string;
  accessExpiresAt: Date;
  expiresAt: Date;
}
const pendingLinkSchema = new Schema<InstamartPendingLinkDocument>({
  completeCodeHash: { type: String, required: true, unique: true },
  userId: { type: Schema.Types.ObjectId, ref: 'User', required: true, index: true },
  clientId: { type: String, required: true },
  accessTokenEnc: { type: String, required: true },
  refreshTokenEnc: { type: String, required: true },
  accessExpiresAt: { type: Date, required: true },
  expiresAt: { type: Date, required: true, expires: 0 },
});
export const InstamartPendingLinkModel = model<InstamartPendingLinkDocument>(
  'InstamartPendingLink',
  pendingLinkSchema,
);

/** The user's working Swiggy connection. `refreshTokenHash` lets a token refresh save only if nobody else did. */
export interface InstamartConnectionDocument {
  userId: Types.ObjectId;
  clientId: string;
  accessTokenEnc: string;
  refreshTokenEnc: string;
  refreshTokenHash: string;
  accessExpiresAt: Date;
  connectedAt: Date;
}
const connectionSchema = new Schema<InstamartConnectionDocument>(
  {
    userId: { type: Schema.Types.ObjectId, ref: 'User', required: true, unique: true },
    clientId: { type: String, required: true },
    accessTokenEnc: { type: String, required: true },
    refreshTokenEnc: { type: String, required: true },
    refreshTokenHash: { type: String, required: true },
    accessExpiresAt: { type: Date, required: true },
    connectedAt: { type: Date, required: true },
  },
  { timestamps: true },
);
export const InstamartConnectionModel = model<InstamartConnectionDocument>(
  'InstamartConnection',
  connectionSchema,
);

export type PreviewLineStatus = 'matched' | 'check' | 'not_available' | 'could_not_check';
export type PreviewStatus = 'ready' | 'filling' | 'filled';

export interface PreviewChoice {
  productId: string;
  spinId: string;
  skuId: string;
  productName: string;
  brand?: string;
  packLabel: string;
  packGrams: number;
  count: number;
  unitPriceInr: number;
  totalInr: number;
}

export interface PreviewLine {
  foodId: string;
  name: string;
  toBuyGrams: number;
  status: PreviewLineStatus;
  choice?: PreviewChoice;
  /** Why it needs a check, or why nothing was found. Plain text for the user. */
  notes: string[];
}

/** A cart the user is about to fill. Product ids and prices only, and the address id (never its text). */
export interface InstamartPreviewDocument {
  userId: Types.ObjectId;
  planId: Types.ObjectId;
  addressId: string;
  lines: PreviewLine[];
  status: PreviewStatus;
  fillStartedAt?: Date;
  filledAt?: Date;
  expiresAt: Date;
  createdAt: Date;
}
const choiceSchema = new Schema<PreviewChoice>(
  {
    productId: String,
    spinId: { type: String, required: true },
    skuId: { type: String, required: true },
    productName: String,
    brand: String,
    packLabel: String,
    packGrams: Number,
    count: { type: Number, required: true },
    unitPriceInr: Number,
    totalInr: Number,
  },
  { _id: false },
);
const previewSchema = new Schema<InstamartPreviewDocument>(
  {
    userId: { type: Schema.Types.ObjectId, ref: 'User', required: true, index: true },
    planId: { type: Schema.Types.ObjectId, ref: 'MealPlan', required: true },
    addressId: { type: String, required: true },
    lines: [
      {
        _id: false,
        foodId: { type: String, required: true },
        name: { type: String, required: true },
        toBuyGrams: { type: Number, required: true },
        status: { type: String, required: true },
        choice: { type: choiceSchema },
        notes: { type: [String], default: [] },
      },
    ],
    status: { type: String, required: true, default: 'ready' },
    fillStartedAt: Date,
    filledAt: Date,
    expiresAt: { type: Date, required: true, expires: 0 },
  },
  { timestamps: { createdAt: true, updatedAt: false } },
);
export const InstamartPreviewModel = model<InstamartPreviewDocument>(
  'InstamartPreview',
  previewSchema,
);
