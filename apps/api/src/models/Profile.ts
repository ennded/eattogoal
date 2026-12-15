import { Schema, model, type Document, type Types } from 'mongoose';

export interface IProfile extends Document {
  _id: Types.ObjectId;
  userId: Types.ObjectId;
  mainGoal: string;
  addOns: string[];
  targetWeightKg?: number;
  targetDate?: Date;
}

const profileSchema = new Schema<IProfile>({
  userId: { type: Schema.Types.ObjectId, ref: 'User', required: true, unique: true, index: true },
  mainGoal: { type: String, required: true },
  addOns: [{ type: String }],
  targetWeightKg: { type: Number },
  targetDate: { type: Date },
});

export const ProfileModel = model<IProfile>('Profile', profileSchema);
