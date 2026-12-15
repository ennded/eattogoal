import { Schema, model, type Document, type Types } from 'mongoose';

export interface IUser extends Document {
  _id: Types.ObjectId;
  phone?: string;
  googleId?: string;
  role: 'user' | 'admin';
  tokenVersion: number;
  createdAt: Date;
}

const userSchema = new Schema<IUser>(
  {
    phone: { type: String, sparse: true, unique: true },
    googleId: { type: String, sparse: true, unique: true },
    role: { type: String, enum: ['user', 'admin'], default: 'user', required: true },
    tokenVersion: { type: Number, default: 0, required: true },
  },
  { timestamps: { createdAt: true, updatedAt: false } },
);

export const UserModel = model<IUser>('User', userSchema);
