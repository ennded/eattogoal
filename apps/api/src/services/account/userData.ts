import type { Types } from 'mongoose';
import { DeletionChallengeModel } from '../../models/DeletionChallenge.js';
import { MealHistoryModel } from '../../models/MealHistory.js';
import { MealPlanModel } from '../../models/MealPlan.js';
import { OtpModel, OtpSendModel } from '../../models/Otp.js';
import { OwnDishModel } from '../../models/OwnDish.js';
import { PantryModel } from '../../models/Pantry.js';
import { ProfileModel } from '../../models/Profile.js';
import { RecipeFeedbackModel } from '../../models/RecipeFeedback.js';
import { RefreshSessionModel } from '../../models/RefreshSession.js';
import { UserModel } from '../../models/User.js';
import {
  InstamartAuthStateModel,
  InstamartConnectionModel,
  InstamartOrderModel,
  InstamartPendingLinkModel,
  InstamartPreviewModel,
} from '../../models/Instamart.js';

// Every collection must be in one of the lists below. userData.test.ts fails when a new model is in none of them.

interface Deletable {
  modelName: string;
  deleteMany: (filter: Record<string, unknown>) => PromiseLike<unknown>;
}
const deletable = (model: unknown) => model as Deletable;

/** Deleted by `userId`. */
export const BY_USER_ID: Deletable[] = [
  RefreshSessionModel,
  DeletionChallengeModel,
  ProfileModel,
  MealPlanModel,
  OwnDishModel,
  MealHistoryModel,
  RecipeFeedbackModel,
  PantryModel,
  InstamartConnectionModel,
  InstamartPendingLinkModel,
  InstamartAuthStateModel,
  InstamartPreviewModel,
  InstamartOrderModel,
].map(deletable);

/** Deleted by phone number. The field that holds it. */
export const BY_PHONE: { model: Deletable; field: string }[] = [
  { model: deletable(OtpModel), field: 'phone' },
  { model: deletable(OtpSendModel), field: '_id' },
];

/** Deleted last: while it is there, an unfinished deletion can still find the phone number. */
export const LAST = deletable(UserModel);

/** Kept for a short time after a deletion, and why. */
export const KEPT_SHORTLY: Record<string, string> = {
  AccountDeletion: 'The random account id for about a day, so old logins stay blocked',
  OtpQuota: 'A keyed hash of the phone number for up to 1 hour, to limit how many codes are sent',
};

/** The same for everyone: nothing in it belongs to a user. */
export const NOT_USER_DATA = ['Food', 'GroceryItem', 'PortionMeasure', 'Recipe', 'InstamartRegistration'];

/** Deletes everything of one user. Safe to run again after a failure: what is gone stays gone. */
export async function deleteUserData(userId: Types.ObjectId): Promise<void> {
  const user = await UserModel.findById(userId, { phone: 1 }).lean();
  for (const model of BY_USER_ID) await model.deleteMany({ userId });
  if (user?.phone) for (const { model, field } of BY_PHONE) await model.deleteMany({ [field]: user.phone });
  await LAST.deleteMany({ _id: userId });
}
