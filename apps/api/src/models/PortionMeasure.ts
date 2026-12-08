import { Schema, model } from 'mongoose';

export interface PortionMeasureDocument {
  name: string;
  grams?: number;
  ml?: number;
  measured: boolean;
}

const portionMeasureSchema = new Schema<PortionMeasureDocument>(
  {
    name: { type: String, required: true, trim: true },
    grams: { type: Number },
    ml: { type: Number },
    measured: { type: Boolean, default: false },
  },
  { timestamps: true },
);

portionMeasureSchema.index({ name: 'text' });

export const PortionMeasureModel = model<PortionMeasureDocument>(
  'PortionMeasure',
  portionMeasureSchema,
);
