import { readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import mongoose, { Mongoose, Schema, type Model } from 'mongoose';
import { beforeAll, describe, expect, it } from 'vitest';
import { BY_PHONE, BY_USER_ID, KEPT_SHORTLY, LAST, NOT_USER_DATA } from './userData.js';

// Delete account must know every collection. A new one that is in no list of userData.ts fails here.

const srcDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const modelsDir = path.join(srcDir, 'models');

const deleted = [...BY_USER_ID.map((m) => m.modelName), ...BY_PHONE.map((p) => p.model.modelName), LAST.modelName];
const lists = [...deleted, ...Object.keys(KEPT_SHORTLY), ...NOT_USER_DATA];

/** Does the schema say that a row belongs to a person? Also looks inside nested parts. */
function holdsUserData(schema: Schema): boolean {
  return Object.entries(schema.paths).some(([name, type]) => {
    const { options, schema: inner } = type as unknown as { options?: { ref?: unknown }; schema?: Schema };
    return options?.ref === 'User' || /(^|\.)(userId|phone|email|googleId)$/i.test(name) || (inner ? holdsUserData(inner) : false);
  });
}

/** What is wrong with the lists, for these models. */
function problems(models: Model<unknown>[]): string[] {
  return models.flatMap((model) => {
    if (!lists.includes(model.modelName)) return [`${model.modelName} is in no list of services/account/userData.ts`];
    if (NOT_USER_DATA.includes(model.modelName) && holdsUserData(model.schema)) return [`${model.modelName} holds user data but is not deleted`];
    return [];
  });
}

const filesIn = (dir: string): string[] =>
  readdirSync(dir, { withFileTypes: true }).flatMap((entry) => (entry.isDirectory() ? filesIn(path.join(dir, entry.name)) : [path.join(dir, entry.name)]));
const code = filesIn(srcDir).filter((file) => file.endsWith('.ts') && !file.endsWith('.test.ts'));

beforeAll(async () => {
  // Every model file, also a new one that nothing else imports yet.
  for (const file of code.filter((f) => path.dirname(f) === modelsDir)) await import(pathToFileURL(file).href);
}, 60_000);

describe('delete account knows every collection', () => {
  it('each model is deleted, kept for a short time with a reason, or holds no user data', () => {
    expect(problems(Object.values(mongoose.models) as Model<unknown>[])).toEqual([]);
    expect(Object.keys(mongoose.models).sort()).toEqual([...lists].sort());
  });

  it('a new collection with user data makes this test fail', () => {
    const other = new Mongoose();
    const diary = other.model('Diary', new Schema({ userId: Schema.Types.ObjectId, text: String })) as unknown as Model<unknown>;
    expect(problems([diary])).toEqual(['Diary is in no list of services/account/userData.ts']);
    const food = other.model('Food', new Schema({ notes: [{ by: { type: Schema.Types.ObjectId, ref: 'User' } }] })) as unknown as Model<unknown>;
    expect(problems([food])).toEqual(['Food holds user data but is not deleted']);
  });

  it('models are made only in src/models, and nothing writes to a collection without a model', () => {
    const outside = code.filter((file) => path.dirname(file) !== modelsDir);
    const wrong = outside.filter((file) => /\bmodel(<[^>]*>)?\(\s*['"]|connection\.collection\(|\.db\.collection\(/.test(readFileSync(file, 'utf8')));
    expect(wrong.map((file) => path.relative(srcDir, file))).toEqual([]);
  });
});
