import { createHash, randomBytes } from 'node:crypto';
import { Types } from 'mongoose';
import type { Allergen, UserDietType } from '@eat2goal/shared';
import { INSTAMART_APP_DEEP_LINK } from '../../config/constants.js';
import { ApiError } from '../../middleware/errorHandler.js';
import { FoodModel } from '../../models/Food.js';
import { GroceryItemModel } from '../../models/GroceryItem.js';
import {
  InstamartAuthStateModel,
  InstamartConnectionModel,
  InstamartOrderModel,
  InstamartPendingLinkModel,
  InstamartPreviewModel,
  InstamartRegistrationModel,
  type InstamartPreviewDocument,
  type PreviewLine,
} from '../../models/Instamart.js';
import { MealPlanModel } from '../../models/MealPlan.js';
import { ProfileModel } from '../../models/Profile.js';
import { decrypt, encrypt } from '../encryption.js';
import { loadGroceryList } from '../grocery/groceryList.js';
import { assertCurrentList, assertNotReplaced } from '../planner/activePlans.js';
import { notEligibleError } from '../planner/plannerContext.js';
import { InstamartCheckout } from './checkout.js';
import { InstamartError } from './errors.js';
import { mapWithLimit, searchAndMatch } from './match.js';
import type { CartLine, InstamartCart, InstamartClient, UpdateCartResult } from './types.js';

const STATE_TTL_MS = 10 * 60 * 1000;
const PENDING_LINK_TTL_MS = 5 * 60 * 1000;
const PREVIEW_TTL_MS = 30 * 60 * 1000;
/** A fill that started longer ago than this was cut off (for example the server stopped). */
export const FILL_STALE_MS = 2 * 60 * 1000;
/** Refresh the access token when less than this is left (Swiggy's advice: 60 s). */
const REFRESH_MARGIN_MS = 60 * 1000;
const SEARCH_CONCURRENCY = 3;
/** Extra of a food that keeps for at most this long gets a "use within" tip. */
const SPOILS_SOON_DAYS = 14;
export const MINIMUM_ORDER_INR = 99;

const sha256 = (value: string) => createHash('sha256').update(value).digest('hex');
const randomToken = () => randomBytes(32).toString('base64url');
const pkceChallenge = (verifier: string) =>
  createHash('sha256').update(verifier).digest('base64url');
const money = (n: number) => Math.round(n * 100) / 100;

export interface InstamartServiceOptions {
  client: InstamartClient;
  tokenKey: string;
  redirectUri: string;
  now?: () => Date;
  /** INSTAMART_CHECKOUT_ENABLED: the user may order and pay from the app. Off: the app only fills the cart. */
  checkoutEnabled?: boolean;
}

/** Swiggy failures as API errors. "Reconnect" is 409, not 401, so the app does not log the user out of Eat2Goal. */
export function toApiError(err: unknown): unknown {
  if (!(err instanceof InstamartError)) return err;
  if (err.kind === 'auth' || err.kind === 'reconnect') {
    return new ApiError(
      409,
      'INSTAMART_RECONNECT',
      'Your Swiggy login has expired. Connect Swiggy again to go on.',
    );
  }
  if (err.kind === 'unavailable' || err.kind === 'uncertain')
    return new ApiError(
      503,
      'INSTAMART_UNAVAILABLE',
      'Swiggy is not answering right now. Please try again in a few minutes.',
    );
  return new ApiError(502, 'INSTAMART_REJECTED', `Swiggy could not do this: ${err.message}`);
}

/** Deletes login states, pending links and previews that have expired. MongoDB's TTL index does this too, more slowly. */
export async function deleteExpiredInstamartData(now: Date = new Date()): Promise<void> {
  const expired = { expiresAt: { $lte: now } };
  await Promise.all([
    InstamartAuthStateModel.deleteMany(expired),
    InstamartPendingLinkModel.deleteMany(expired),
    InstamartPreviewModel.deleteMany(expired),
  ]);
}

/**
 * Removes everything Instamart keeps for a user: connection, pending links, login states, previews and orders. For
 * delete account, and for disconnect, which keeps an order that is still open so it cannot be placed a second time.
 */
export async function deleteInstamartUserData(
  userId: string | Types.ObjectId,
  { keepOpenOrder = false } = {},
): Promise<void> {
  await Promise.all([
    InstamartConnectionModel.deleteMany({ userId }),
    InstamartPendingLinkModel.deleteMany({ userId }),
    InstamartAuthStateModel.deleteMany({ userId }),
    InstamartPreviewModel.deleteMany({ userId }),
    InstamartOrderModel.deleteMany({ userId, ...(keepOpenOrder ? { active: { $ne: true } } : {}) }),
  ]);
}

export class InstamartService {
  private readonly client: InstamartClient;
  private readonly tokenKey: string;
  private readonly redirectUri: string;
  private readonly now: () => Date;
  /** One refresh at a time per user in this process: refresh tokens rotate, so a second refresh with the old one would fail. */
  private readonly refreshing = new Map<string, Promise<string>>();
  private readonly openCheckout: InstamartCheckout | null;

  constructor({ client, tokenKey, redirectUri, now, checkoutEnabled }: InstamartServiceOptions) {
    this.client = client;
    this.tokenKey = tokenKey;
    this.redirectUri = redirectUri;
    this.now = now ?? (() => new Date());
    this.openCheckout = checkoutEnabled
      ? new InstamartCheckout({
          client,
          withToken: (userId, call) => this.withToken(userId, call),
          now: this.now,
        })
      : null;
  }

  /** Ordering and payment. Refused while INSTAMART_CHECKOUT_ENABLED is not true. */
  get checkout(): InstamartCheckout {
    if (!this.openCheckout)
      throw new ApiError(
        404,
        'CHECKOUT_DISABLED',
        'Ordering from Eat2Goal is not available. Open Swiggy to pay.',
      );
    return this.openCheckout;
  }

  private seal = (value: string) => encrypt(value, this.tokenKey);
  private open = (value: string) => decrypt(value, this.tokenKey);
  private later = (ms: number) => new Date(this.now().getTime() + ms);

  // ---------------------------------------------------------------------------------------------
  // Connect
  // ---------------------------------------------------------------------------------------------

  private async clientId(): Promise<string> {
    const saved = await InstamartRegistrationModel.findOne({
      redirectUri: this.redirectUri,
    }).lean();
    if (saved) return saved.clientId;
    const clientId = await this.client.register(this.redirectUri);
    // Two first connects at once: the first saved id wins and both use it.
    await InstamartRegistrationModel.updateOne(
      { redirectUri: this.redirectUri },
      { $setOnInsert: { clientId } },
      { upsert: true },
    );
    return (await InstamartRegistrationModel.findOne({ redirectUri: this.redirectUri }).lean())!
      .clientId;
  }

  /** Starts the Swiggy login. The state belongs to this user, works once, for 10 minutes. */
  async startConnect(userId: string): Promise<{ authorizeUrl: string }> {
    await deleteExpiredInstamartData(this.now());
    const clientId = await this.clientId();
    const state = randomToken();
    const codeVerifier = randomToken();
    await InstamartAuthStateModel.create({
      stateHash: sha256(state),
      userId,
      codeVerifierEnc: this.seal(codeVerifier),
      clientId,
      redirectUri: this.redirectUri,
      expiresAt: this.later(STATE_TTL_MS),
    });
    return {
      authorizeUrl: this.client.authorizeUrl({
        clientId,
        redirectUri: this.redirectUri,
        state,
        codeChallenge: pkceChallenge(codeVerifier),
      }),
    };
  }

  /**
   * Swiggy's redirect after login. Swaps the code for tokens, but keeps them as a pending link that cannot be
   * used yet. Returns the fixed app deep link with a one-time code; the app then sends it with the user's
   * login (completeConnect). The target is never taken from the request.
   */
  async handleCallback(query: { code?: string; state?: string; error?: string }): Promise<string> {
    const back = (params: Record<string, string>) =>
      `${INSTAMART_APP_DEEP_LINK}?${new URLSearchParams(params).toString()}`;
    const started = query.state
      ? await InstamartAuthStateModel.findOneAndDelete({
          stateHash: sha256(query.state),
          expiresAt: { $gt: this.now() },
        }).lean()
      : null;
    if (!started) return back({ error: 'expired' });
    if (query.error || !query.code) return back({ error: 'denied' });
    try {
      const tokens = await this.client.exchangeCode({
        clientId: started.clientId,
        redirectUri: started.redirectUri,
        code: query.code,
        codeVerifier: this.open(started.codeVerifierEnc),
      });
      const completeCode = randomToken();
      await InstamartPendingLinkModel.deleteMany({ userId: started.userId });
      await InstamartPendingLinkModel.create({
        completeCodeHash: sha256(completeCode),
        userId: started.userId,
        clientId: started.clientId,
        accessTokenEnc: this.seal(tokens.accessToken),
        refreshTokenEnc: this.seal(tokens.refreshToken),
        accessExpiresAt: this.later(tokens.expiresIn * 1000),
        expiresAt: this.later(PENDING_LINK_TTL_MS),
      });
      return back({ code: completeCode });
    } catch {
      return back({ error: 'failed' });
    }
  }

  /** Activates the pending link, only for the logged-in user who started the login. Otherwise its tokens are deleted. */
  async completeConnect(
    userId: string,
    code: string,
  ): Promise<{ connected: true; connectedAt: string }> {
    const pending = await InstamartPendingLinkModel.findOneAndDelete({
      completeCodeHash: sha256(code),
      expiresAt: { $gt: this.now() },
    }).lean();
    if (!pending)
      throw new ApiError(
        400,
        'LINK_EXPIRED',
        'This Swiggy link has expired or was already used. Connect Swiggy again.',
      );
    if (!pending.userId.equals(userId)) {
      // Someone else's login (for example a link sent to trick this user): end that Swiggy session too.
      await this.client.logout(this.open(pending.accessTokenEnc)).catch(() => undefined);
      throw new ApiError(
        403,
        'LINK_NOT_YOURS',
        'This Swiggy link was started from another account. Connect Swiggy again from your own account.',
      );
    }
    const connectedAt = this.now();
    const refreshToken = this.open(pending.refreshTokenEnc);
    await InstamartConnectionModel.updateOne(
      { userId },
      {
        $set: {
          clientId: pending.clientId,
          accessTokenEnc: pending.accessTokenEnc,
          refreshTokenEnc: pending.refreshTokenEnc,
          refreshTokenHash: sha256(refreshToken),
          accessExpiresAt: pending.accessExpiresAt,
          connectedAt,
        },
      },
      { upsert: true },
    );
    return { connected: true, connectedAt: connectedAt.toISOString() };
  }

  async status(userId: string) {
    const connection = await InstamartConnectionModel.findOne({ userId }).lean();
    return {
      connected: Boolean(connection),
      connectedAt: connection?.connectedAt.toISOString() ?? null,
      checkoutEnabled: this.openCheckout !== null,
      /** An order that is still open, so the app can go on with it. */
      activeOrderId: (await this.openCheckout?.activeOrderId(userId)) ?? null,
    };
  }

  /** Ends the user's Swiggy sessions, also one of a login that was not finished. Best effort: Swiggy may be down. */
  async endSessions(userId: string): Promise<void> {
    const [connection, pending] = await Promise.all([
      InstamartConnectionModel.findOne({ userId }).lean(),
      InstamartPendingLinkModel.find({ userId }).lean(),
    ]);
    for (const saved of [connection, ...pending]) {
      if (!saved) continue;
      try {
        await this.client.logout(this.open(saved.accessTokenEnc));
      } catch {
        // The saved login is deleted next anyway.
      }
    }
  }

  /** Ends the Swiggy session (best effort) and removes the user's connection and previews. */
  async disconnect(userId: string): Promise<void> {
    await this.endSessions(userId);
    await deleteInstamartUserData(userId, { keepOpenOrder: true });
  }

  // ---------------------------------------------------------------------------------------------
  // Tokens
  // ---------------------------------------------------------------------------------------------

  /**
   * A working access token. Refreshes it when it is about to expire. Refresh tokens rotate, so the new pair is
   * saved only if no other request saved one first; the loser uses the winner's token.
   */
  private async accessToken(userId: string, refusedToken?: string): Promise<string> {
    const { usable } = await this.readConnection(userId, refusedToken);
    if (usable !== null) return usable;

    const running = this.refreshing.get(userId);
    if (running) return running;
    // Read again inside the one refresh: another one may have finished since the read above, and its old
    // refresh token must not be sent to Swiggy a second time.
    const refresh = this.readConnection(userId, refusedToken)
      .then((now) => now.usable ?? this.refreshNow(userId, now.connection))
      .finally(() => this.refreshing.delete(userId));
    this.refreshing.set(userId, refresh);
    return refresh;
  }

  /** The saved connection, and its access token when that can still be used (null: refresh first). */
  private async readConnection(userId: string, refusedToken?: string) {
    const connection = await InstamartConnectionModel.findOne({ userId }).lean();
    if (!connection) throw new ApiError(409, 'INSTAMART_NOT_CONNECTED', 'Connect Swiggy first.');
    const current = this.open(connection.accessTokenEnc);
    // After a refused token, a different saved one was just made by another request: use it.
    const good =
      refusedToken !== undefined
        ? current !== refusedToken
        : connection.accessExpiresAt.getTime() - this.now().getTime() > REFRESH_MARGIN_MS;
    return { connection, usable: good ? current : null };
  }

  /** Removes the connection Swiggy ended, but never a newer one saved in the meantime. */
  private async dropConnection(userId: string, deadToken: string): Promise<void> {
    const connection = await InstamartConnectionModel.findOne({ userId }).lean();
    if (connection && this.open(connection.accessTokenEnc) === deadToken)
      await InstamartConnectionModel.deleteOne({
        _id: connection._id,
        refreshTokenHash: connection.refreshTokenHash,
      });
  }

  private async refreshNow(
    userId: string,
    connection: {
      _id: Types.ObjectId;
      clientId: string;
      refreshTokenEnc: string;
      refreshTokenHash: string;
    },
  ): Promise<string> {
    const oldRefresh = this.open(connection.refreshTokenEnc);
    let tokens;
    try {
      tokens = await this.client.refresh({
        clientId: connection.clientId,
        refreshToken: oldRefresh,
      });
    } catch (err) {
      if (err instanceof InstamartError && err.kind === 'reconnect') {
        const now = await InstamartConnectionModel.findOne({ userId }).lean();
        // Another request refreshed with the same token a moment ago: use its new token.
        if (now && now.refreshTokenHash !== connection.refreshTokenHash)
          return this.open(now.accessTokenEnc);
        await InstamartConnectionModel.deleteOne({
          _id: connection._id,
          refreshTokenHash: connection.refreshTokenHash,
        });
      }
      throw err;
    }
    const saved = await InstamartConnectionModel.updateOne(
      { _id: connection._id, refreshTokenHash: connection.refreshTokenHash },
      {
        $set: {
          accessTokenEnc: this.seal(tokens.accessToken),
          refreshTokenEnc: this.seal(tokens.refreshToken),
          refreshTokenHash: sha256(tokens.refreshToken),
          accessExpiresAt: this.later(tokens.expiresIn * 1000),
        },
      },
    );
    if (saved.matchedCount === 1) return tokens.accessToken;
    const winner = await InstamartConnectionModel.findOne({ userId }).lean();
    if (!winner) throw new InstamartError('reconnect', 'The Swiggy connection was removed');
    return this.open(winner.accessTokenEnc);
  }

  /** Runs a Swiggy call with the user's token. A refused token is refreshed once; refused again means reconnect. */
  private async withToken<T>(
    userId: string,
    call: (accessToken: string) => Promise<T>,
  ): Promise<T> {
    const token = await this.accessToken(userId);
    try {
      return await call(token);
    } catch (err) {
      // Swiggy ended the session (419): the saved connection is useless, so it must not say "connected".
      if (err instanceof InstamartError && err.kind === 'reconnect')
        await this.dropConnection(userId, token);
      if (!(err instanceof InstamartError && err.kind === 'auth')) throw err;
    }
    const fresh = await this.accessToken(userId, token);
    try {
      return await call(fresh);
    } catch (err) {
      if (err instanceof InstamartError && (err.kind === 'auth' || err.kind === 'reconnect')) {
        await this.dropConnection(userId, fresh);
        throw new InstamartError('reconnect', 'Swiggy refused the refreshed token');
      }
      throw err;
    }
  }

  // ---------------------------------------------------------------------------------------------
  // Addresses, preview and fill
  // ---------------------------------------------------------------------------------------------

  /** The user's saved Swiggy addresses, to pick one. Nothing is stored. */
  async addresses(userId: string) {
    const list = await this.withToken(userId, (t) => this.client.getAddresses(t));
    return list.map((a) => ({
      id: a.id,
      label: a.addressTag ?? a.addressCategory ?? 'Address',
      addressLine: a.addressLine,
    }));
  }

  /** Searches each item still to buy (3 at a time) and picks products. Saves a preview that the user confirms. */
  async preview(userId: string, planId: string, addressId: string) {
    await deleteExpiredInstamartData(this.now());
    const [plan, profile] = await Promise.all([
      MealPlanModel.findOne({ _id: planId, userId }),
      ProfileModel.findOne({ userId }, { dietType: 1, allergens: 1, healthEligible: 1 }).lean(),
    ]);
    if (profile?.healthEligible === false) throw notEligibleError();
    if (!plan) throw new ApiError(404, 'NOT_FOUND', 'Plan not found');
    if (plan.status !== 'approved')
      throw new ApiError(409, 'PLAN_NOT_APPROVED', 'Approve the plan to fill your cart.');
    await assertNotReplaced(plan._id);
    if (!plan.grocery)
      throw new ApiError(
        409,
        'GROCERY_LIST_UNAVAILABLE',
        'This plan has no grocery list. Build a new plan.',
      );
    if (!(await InstamartConnectionModel.exists({ userId })))
      throw new ApiError(409, 'INSTAMART_NOT_CONNECTED', 'Connect Swiggy first.');

    const list = await loadGroceryList(userId, plan.grocery, this.now(), plan.approvedAt);
    const toBuy = list.items.filter((item) => item.toBuyGrams > 0);
    if (toBuy.length === 0)
      throw new ApiError(409, 'NOTHING_TO_BUY', 'You have everything for this plan at home.');
    const foods = await FoodModel.find(
      { _id: { $in: toBuy.map((i) => i.foodId) } },
      { name: 1, displayName: 1, localNames: 1, category: 1, densityGPerMl: 1, gramsPerPiece: 1, gramsPerBunch: 1 },
    ).lean();
    const shelfLife = await shelfLifeByFood(toBuy.map((i) => i.foodId));
    const foodById = new Map(foods.map((f) => [f._id.toString(), f]));
    const user = {
      dietType: profile?.dietType as UserDietType | undefined,
      allergens: (profile?.allergens ?? []) as Allergen[],
    };

    const lines = await mapWithLimit(
      toBuy,
      SEARCH_CONCURRENCY,
      async (item): Promise<PreviewLine> => {
        const food = foodById.get(item.foodId);
        const name = food?.name ?? item.name;
        try {
          // Only the food's names go to Swiggy: never health details, goals or anything about the user.
          const line = await searchAndMatch(
            {
              foodId: item.foodId,
              name,
              displayName: item.name,
              localNames: food?.localNames ?? [],
              category: food?.category ?? 'other',
              toBuyGrams: item.toBuyGrams,
              densityGPerMl: food?.densityGPerMl,
              gramsPerPiece: food?.gramsPerPiece,
              gramsPerBunch: food?.gramsPerBunch,
            },
            user,
            (query) =>
              this.withToken(userId, (t) => this.client.searchProducts(t, { query, addressId })),
          );
          const days = shelfLife.get(item.foodId);
          if (line.choice?.extraGrams && days !== undefined && days <= SPOILS_SOON_DAYS)
            line.choice.useWithinDays = days;
          return line;
        } catch (err) {
          if (
            err instanceof ApiError ||
            (err instanceof InstamartError && err.kind === 'reconnect')
          )
            throw err;
          return {
            foodId: item.foodId,
            name: item.name,
            toBuyGrams: item.toBuyGrams,
            status: 'could_not_check',
            notes: ['Instamart did not answer for this item. Try again.'],
          };
        }
      },
    );
    if (lines.every((l) => l.status === 'could_not_check'))
      throw new InstamartError('unavailable', 'Every search failed');

    const preview = await InstamartPreviewModel.create({
      userId,
      planId: plan._id,
      listVersion: plan.grocery.version ?? 0,
      addressId,
      lines,
      status: 'ready',
      expiresAt: this.later(PREVIEW_TTL_MS),
    });
    return toPreviewDto(preview);
  }

  /**
   * Fills the Swiggy cart from a preview, after the user confirmed it. update_cart REPLACES the whole cart, so a
   * cart that already has items needs `replaceCart`. Then get_cart checks what Swiggy really kept.
   * Never places an order.
   */
  async fill(
    userId: string,
    previewId: string,
    options: { include: string[]; replaceCart: boolean },
  ) {
    if (await this.openCheckout?.activeOrderId(userId))
      throw new ApiError(
        409,
        'ORDER_IN_PROGRESS',
        'You have an order in progress. Wait for it to finish before you change the cart.',
      );
    // The user may have approved a newer plan, or changed a dish, since this preview was made.
    const own = await InstamartPreviewModel.findOne({ _id: previewId, userId }, { planId: 1, listVersion: 1 }).lean();
    if (own) await assertCurrentList(own);
    const now = this.now();
    const staleBefore = new Date(now.getTime() - FILL_STALE_MS);
    // Atomic claim: a double tap fills once. A fill cut off long ago may be tried again.
    const before = await InstamartPreviewModel.findOneAndUpdate(
      {
        _id: previewId,
        userId,
        expiresAt: { $gt: now },
        $or: [{ status: 'ready' }, { status: 'filling', fillStartedAt: { $lt: staleBefore } }],
      },
      { $set: { status: 'filling', fillStartedAt: now } },
      { returnDocument: 'before' },
    ).lean();
    if (!before) {
      const preview = await InstamartPreviewModel.findOne({ _id: previewId, userId }).lean();
      if (!preview) throw new ApiError(404, 'NOT_FOUND', 'Preview not found');
      if (preview.expiresAt <= now)
        throw new ApiError(
          410,
          'PREVIEW_EXPIRED',
          'This preview has expired. Make a new one, prices may have changed.',
        );
      if (preview.status === 'filled')
        throw new ApiError(
          409,
          'ALREADY_FILLED',
          'Your cart was already filled from this preview.',
        );
      throw new ApiError(409, 'FILL_IN_PROGRESS', 'Your cart is being filled. Wait a moment.');
    }
    const recovered = before.status === 'filling';
    const release = () =>
      InstamartPreviewModel.updateOne(
        { _id: previewId, status: 'filling', fillStartedAt: now },
        { $set: { status: 'ready' }, $unset: { fillStartedAt: 1 } },
      );

    try {
      const checkable = new Set(
        before.lines.filter((l) => l.status === 'check' && l.choice).map((l) => l.foodId),
      );
      const unknown = options.include.filter((id) => !checkable.has(id));
      if (unknown.length > 0)
        throw new ApiError(
          400,
          'UNKNOWN_ITEM',
          'Only items marked "please check" can be added this way.',
        );
      const chosen = before.lines.filter(
        (l) => l.choice && (l.status === 'matched' || options.include.includes(l.foodId)),
      );
      if (chosen.length === 0)
        throw new ApiError(400, 'NOTHING_TO_ADD', 'No product was picked for any item.');

      // Read the cart first: after a cut-off fill it may already hold these items.
      const current = await this.withToken(userId, (t) => this.client.getCart(t));
      if (current.items.length > 0 && !options.replaceCart) {
        throw new ApiError(
          409,
          'CART_NOT_EMPTY',
          recovered
            ? `Your Swiggy cart has ${current.items.length} items, maybe from the last try that was cut off. Filling replaces the whole cart. Confirm again to replace it.`
            : `Your Swiggy cart already has ${current.items.length} items. Filling replaces the whole cart. Confirm again to replace it.`,
          { itemCount: current.items.length, recovered },
        );
      }
      const items: CartLine[] = chosen.map((l) => ({
        spinId: l.choice!.spinId,
        skuId: l.choice!.skuId,
        quantity: l.choice!.count,
      }));
      // Again, just before the cart is filled: a dish may have changed while Swiggy answered.
      await assertCurrentList(before);
      const updated = await this.withToken(userId, (t) =>
        this.client.updateCart(t, { items, addressId: before.addressId }),
      );
      const cart = await this.withToken(userId, (t) => this.client.getCart(t));
      await InstamartPreviewModel.updateOne(
        { _id: previewId },
        { $set: { status: 'filled', filledAt: this.now() }, $unset: { fillStartedAt: 1 } },
      );
      return fillReport(before.lines, chosen, updated, cart, this.openCheckout !== null);
    } catch (err) {
      await release();
      throw err;
    }
  }
}

/** The shortest shelf life saved for each food's grocery items. */
async function shelfLifeByFood(foodIds: string[]): Promise<Map<string, number>> {
  const items = await GroceryItemModel.find(
    { foodIds: { $in: foodIds } },
    { foodIds: 1, shelfLifeDays: 1 },
  ).lean();
  const days = new Map<string, number>();
  for (const item of items)
    for (const id of item.foodIds.map(String))
      days.set(id, Math.min(days.get(id) ?? Infinity, item.shelfLifeDays));
  return days;
}

function toPreviewDto(preview: InstamartPreviewDocument & { _id: Types.ObjectId }) {
  const lines = preview.lines.map(({ foodId, name, toBuyGrams, status, choice, notes }) => ({
    foodId,
    name,
    toBuyGrams,
    status,
    choice: choice ?? null,
    notes,
  }));
  const matched = lines.filter((l) => l.status === 'matched');
  const totalInr = money(matched.reduce((sum, l) => sum + (l.choice?.totalInr ?? 0), 0));
  return {
    id: preview._id.toString(),
    planId: preview.planId.toString(),
    expiresAt: preview.expiresAt.toISOString(),
    lines,
    /** The cost of the items that will be added. "Please check" items are not in it. */
    totalInr,
    belowMinimum: totalInr < MINIMUM_ORDER_INR,
    minimumOrderInr: MINIMUM_ORDER_INR,
    counts: {
      matched: matched.length,
      check: lines.filter((l) => l.status === 'check').length,
      notAvailable: lines.filter((l) => l.status === 'not_available').length,
      couldNotCheck: lines.filter((l) => l.status === 'could_not_check').length,
    },
  };
}

/** What Swiggy kept, compared with what was asked for and with the preview prices. */
function fillReport(
  all: PreviewLine[],
  chosen: PreviewLine[],
  updated: UpdateCartResult,
  cart: InstamartCart,
  canOrderHere: boolean,
) {
  const inCart = new Map(cart.items.map((i) => [i.spinId, i]));
  const removed: { name: string; reason: string }[] = [];
  const reduced: { name: string; requested: number; added: number }[] = [];
  const priceChanges: { name: string; previewUnitInr: number; swiggyUnitInr: number }[] = [];
  let swiggyTotal = 0;

  for (const line of chosen) {
    const choice = line.choice!;
    const item = inCart.get(choice.spinId);
    if (!item) {
      const unserviceable = cart.unserviceableItems.some((u) => u.spinId === choice.spinId);
      removed.push({
        name: line.name,
        reason: unserviceable ? 'Not delivered to this address' : 'Out of stock',
      });
      continue;
    }
    if (item.quantity < choice.count)
      reduced.push({ name: line.name, requested: choice.count, added: item.quantity });
    if (Math.abs(item.discountedFinalPrice - choice.unitPriceInr) >= 0.01) {
      priceChanges.push({
        name: line.name,
        previewUnitInr: choice.unitPriceInr,
        swiggyUnitInr: item.discountedFinalPrice,
      });
    }
    swiggyTotal += item.discountedFinalPrice * item.quantity;
  }
  // update_cart may report a cap that get_cart does not show the same way: add it once.
  for (const r of updated.reducedQuantityItems) {
    const line = chosen.find((l) => l.choice?.spinId === r.spinId);
    const name = line?.name ?? r.itemName;
    if (!reduced.some((x) => x.name === name))
      reduced.push({ name, requested: r.requestedQuantity, added: r.cappedQuantity });
  }

  const itemsTotalInr = money(swiggyTotal);
  const toPayInr = cart.toPayInr;
  const previewTotalInr = money(chosen.reduce((sum, l) => sum + l.choice!.totalInr, 0));
  return {
    added: chosen
      .filter((l) => inCart.has(l.choice!.spinId))
      .map((l) => ({
        name: l.name,
        productName: l.choice!.productName,
        count: inCart.get(l.choice!.spinId)!.quantity,
      })),
    removed,
    reduced,
    notAdded: all
      .filter((l) => !chosen.includes(l))
      .map((l) => ({ name: l.name, status: l.status })),
    /** The preview's total for every item that was asked for. */
    previewTotalInr,
    /** Swiggy's item prices x quantities for what is in the cart now. No fees. */
    itemsTotalInr,
    /** Fees from Swiggy's bill (delivery, handling, discounts). Not price changes. */
    fees: cart.fees,
    /** Everything Swiggy adds on top of the items: to pay minus the items. null when Swiggy sent no amount to pay. */
    otherChargesInr: toPayInr === null ? null : money(toPayInr - itemsTotalInr),
    /** The final amount to pay in the Swiggy app. */
    toPayInr,
    priceChanges,
    /** True only when an item's price changed. Fees never count as a price change. */
    priceChanged: priceChanges.length > 0,
    belowMinimum: itemsTotalInr < MINIMUM_ORDER_INR,
    minimumOrderInr: MINIMUM_ORDER_INR,
    warnings: [cart.addressWarning, cart.cartWarning].filter((w): w is string => Boolean(w)),
    message: canOrderHere
      ? 'Your Instamart cart is ready. Nothing is ordered yet. Check the bill next.'
      : 'Your Instamart cart is ready. Open the Swiggy app to check it and pay. Eat2Goal never places the order.',
  };
}
