import { useCallback, useEffect, useRef, useState } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { useRouter } from 'expo-router';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import * as Haptics from 'expo-haptics';
import { CalendarDays, CircleAlert, MapPin, ShoppingCart, WifiOff } from 'lucide-react-native';
import Animated, { FadeIn, FadeInDown } from 'react-native-reanimated';
import { BackHeader } from '../../../src/components/BackHeader';
import { BlockSkeleton } from '../../../src/components/BlockSkeleton';
import { Button } from '../../../src/components/Button';
import { CenterMessage } from '../../../src/components/CenterMessage';
import { Screen } from '../../../src/components/Screen';
import { Toast } from '../../../src/components/Toast';
import { Sheet } from '../../../src/components/grocery/Sheet';
import { AddressCard } from '../../../src/components/instamart/AddressCard';
import { BusyCard } from '../../../src/components/instamart/BusyCard';
import { OpenWebsiteSheet } from '../../../src/components/instamart/OpenWebsiteSheet';
import { ConnectIntro } from '../../../src/components/instamart/ConnectIntro';
import { FillResultView } from '../../../src/components/instamart/FillResultView';
import { FlowProgress, ORDER_STEPS } from '../../../src/components/instamart/FlowProgress';
import { PaymentWaiting } from '../../../src/components/instamart/PaymentWaiting';
import { PreviewRow } from '../../../src/components/instamart/PreviewRow';
import { ReviewPay } from '../../../src/components/instamart/ReviewPay';
import { PlanNotice } from '../../../src/components/plan/PlanNotice';
import {
  connectWithBrowser,
  createPreview,
  describeInstamartError,
  fetchAddresses,
  fetchInstamartStatus,
  fillCart,
  formatInr,
  formatTime,
  isTickable,
  itemsToAdd,
  openPayment,
  openSwiggyApp,
  openSwiggyWebsite,
  previewTotal,
  returnErrorText,
  type CartPreview,
  type InstamartProblem,
  type InstamartStatus,
  type NewSwiggyOrder,
  type PreviewLine,
} from '../../../src/lib/instamartService';
import { fetchCurrentPlan, shouldRetry } from '../../../src/lib/planService';
import { useAuthStore } from '../../../src/stores/authStore';
import { useInstamartStore } from '../../../src/stores/instamartStore';
import { colors, fontFamily, fontSize, radius, spacing, text } from '../../../src/theme/tokens';

const ICON = { size: 40, color: colors.primary, strokeWidth: 2 } as const;
const TITLE = 'Fill Swiggy cart';
// Shown first in the preview: what needs the user, then what is added, then what is missing.
const SECTIONS: { status: PreviewLine['status']; title: string }[] = [
  { status: 'check', title: 'Please check' },
  { status: 'matched', title: 'Will be added' },
  { status: 'not_available', title: 'Not on Instamart' },
  { status: 'could_not_check', title: "Couldn't check" },
];

const haptic = (type: Haptics.NotificationFeedbackType) => {
  void Haptics.notificationAsync(type).catch(() => undefined);
};
const tickHaptic = () => {
  void Haptics.selectionAsync().catch(() => undefined);
};

/** True once the preview's prices are no longer held. Updates by itself at the expiry time. */
function useExpired(expiresAt: string | undefined): boolean {
  const [expired, setExpired] = useState(false);
  useEffect(() => {
    setExpired(false);
    if (!expiresAt) return;
    const ms = new Date(expiresAt).getTime() - Date.now();
    if (ms <= 0) {
      setExpired(true);
      return;
    }
    const timer = setTimeout(() => setExpired(true), Math.min(ms, 2_000_000_000));
    return () => clearTimeout(timer);
  }, [expiresAt]);
  return expired;
}

/**
 * Grocery list to Swiggy Instamart cart: connect Swiggy, pick an address, check the preview, confirm, fill, and
 * open Swiggy to pay. When the API allows ordering, the user can also see the bill, choose how to pay and order here.
 * Every number is from the API.
 */
export default function InstamartScreen() {
  const router = useRouter();
  const queryClient = useQueryClient();
  const userId = useAuthStore((s) => s.user?.id);
  const statusKey = ['instamart', userId];

  const status = useQuery({ queryKey: statusKey, queryFn: fetchInstamartStatus, retry: shouldRetry });
  const plan = useQuery({ queryKey: ['plan', userId], queryFn: fetchCurrentPlan, retry: shouldRetry });
  const flow = useInstamartStore();
  const { addressId, preview, result } = flow;
  const connected = status.data?.connected === true;
  const canOrder = status.data?.checkoutEnabled === true;
  // The order just placed, or one still open from before the app was closed.
  const orderId = flow.order?.id ?? status.data?.activeOrderId ?? null;
  // After a new login the preview is kept, but the address must be one of this Swiggy account.
  const [relinked, setRelinked] = useState(false);
  const addresses = useQuery({
    queryKey: ['instamart', userId, 'addresses'],
    queryFn: fetchAddresses,
    enabled: connected && !orderId && (relinked || (!preview && !result)),
    retry: shouldRetry,
  });

  const [problem, setProblem] = useState<InstamartProblem | null>(null);
  const [sheet, setSheet] = useState<null | 'confirm' | { replace: string }>(null);
  const [askWebsite, setAskWebsite] = useState(false);
  const [toast, setToast] = useState<string | null>(null);
  const hideToast = useCallback(() => setToast(null), []);
  const [serverExpired, setServerExpired] = useState(false);
  const expired = useExpired(preview?.expiresAt) || serverExpired;
  // What "Try again" repeats.
  const lastAction = useRef<(() => void) | null>(null);

  // Leaving the flow starts it fresh next time (a preview is only good for a few minutes anyway).
  // An answer that comes after leaving is dropped, so it cannot show up the next time.
  const mounted = useRef(true);
  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
      useInstamartStore.getState().reset();
    };
  }, []);

  /** Shows the problem. When Swiggy ended the login: the Connect step, and after it the same cart step again. */
  const fail = (err: unknown) => {
    const p = describeInstamartError(err);
    haptic(Haptics.NotificationFeedbackType.Error);
    if (p.kind === 'reconnect' || p.kind === 'notConnected') {
      queryClient.setQueryData(statusKey, { connected: false, connectedAt: null });
      queryClient.removeQueries({ queryKey: [...statusKey, 'addresses'] });
      setRelinked(true);
    }
    if (p.kind === 'expired') setServerExpired(true);
    setProblem(p);
  };

  const connect = useMutation({
    mutationFn: connectWithBrowser,
    onMutate: () => setProblem(null),
    onSuccess: async (outcome) => {
      if (outcome === 'connected') haptic(Haptics.NotificationFeedbackType.Success);
      else if (outcome !== 'cancelled') setProblem({ kind: 'other', offline: false, ...returnErrorText(outcome.error) });
      // Also after "cancelled": the deep link route may have finished the link while the browser closed.
      await queryClient.invalidateQueries({ queryKey: statusKey });
    },
    onError: fail,
  });

  const check = useMutation({
    mutationFn: ({ planId, address }: { planId: string; address: string }) => createPreview(planId, address),
    onMutate: () => {
      setProblem(null);
      setServerExpired(false);
    },
    onSuccess: (next) => {
      if (!mounted.current) return;
      useInstamartStore.getState().setPreview(next);
      tickHaptic();
    },
    onError: fail,
  });

  // Set before mutate, so a second tap in the same frame sends nothing. The API also fills a preview only once.
  const fillLock = useRef(false);
  const fill = useMutation({
    mutationFn: ({ target, include, replaceCart }: { target: CartPreview; include: string[]; replaceCart: boolean }) =>
      fillCart(target.id, include, replaceCart),
    onMutate: () => setProblem(null),
    onSuccess: (r) => {
      if (!mounted.current) return;
      setSheet(null);
      useInstamartStore.getState().setResult(r);
      const changed = r.removed.length > 0 || r.reduced.length > 0 || r.priceChanged;
      haptic(changed ? Haptics.NotificationFeedbackType.Warning : Haptics.NotificationFeedbackType.Success);
    },
    onError: (err) => {
      const p = describeInstamartError(err);
      if (p.kind === 'cartNotEmpty') {
        // The second yes: only an explicit "Replace cart" sends replaceCart.
        haptic(Haptics.NotificationFeedbackType.Warning);
        setSheet({ replace: p.message });
        return;
      }
      setSheet(null);
      fail(err);
    },
    onSettled: () => {
      fillLock.current = false;
    },
  });

  const busy = connect.isPending || check.isPending || fill.isPending;

  // The confirm sheet closes when the prices stop being held: the footer then offers "Check prices again".
  // A fill already sent goes on; the API decides if the preview was still good.
  const fillPending = fill.isPending;
  useEffect(() => {
    if (expired && !fillPending) setSheet(null);
  }, [expired, fillPending]);

  const startConnect = () => {
    if (busy) return;
    lastAction.current = startConnect;
    connect.mutate();
  };
  const startCheck = () => {
    if (busy || !addressId || !plan.data) return;
    const args = { planId: plan.data.id, address: addressId };
    lastAction.current = () => check.mutate(args);
    check.mutate(args);
  };
  const sendFill = (replaceCart: boolean) => {
    if (fillLock.current || !preview || expired) return;
    fillLock.current = true;
    // Only "please check" items of this preview that the user ticked.
    const include = flow.ticked.filter((id) => preview.lines.some((l) => l.foodId === id && isTickable(l)));
    const args = { target: preview, include, replaceCart };
    lastAction.current = () => {
      if (fillLock.current) return;
      fillLock.current = true;
      fill.mutate(args);
    };
    fill.mutate(args);
  };
  const closeSheet = () => {
    if (!fill.isPending) setSheet(null);
  };
  const toAddress = () => {
    setProblem(null);
    setServerExpired(false);
    flow.dropPreview();
  };
  const pay = async () => {
    if (!(await openSwiggyApp())) setAskWebsite(true);
  };
  const payOnWebsite = async () => {
    setAskWebsite(false);
    if (!(await openSwiggyWebsite())) setToast('Could not open Swiggy. Open the Swiggy app yourself to pay.');
  };
  /** Leaves the cart fill for the main tabs, also when the app was opened here by the Swiggy link. */
  const leave = () => (router.canGoBack() ? router.back() : router.replace('/grocery'));
  const onBack = () => {
    if (busy) return;
    if (!connected) {
      leave();
      return;
    }
    if (flow.reviewing && !orderId) {
      flow.setReviewing(false);
      return;
    }
    if (preview && !result) toAddress();
    else leave();
  };

  const onOrdered = async (order: NewSwiggyOrder) => {
    // The Plan tab warns before a change once groceries are ordered.
    void queryClient.invalidateQueries({ queryKey: ['plan', userId] });
    if (!mounted.current) return;
    useInstamartStore.getState().setOrder({ id: order.id, payUrl: order.payUrl });
    if (order.payUrl && !(await openPayment(order.payUrl))) setToast('Could not open the payment page. Tap "Open payment again".');
  };
  /** The order is not open any more, so the next visit starts a new cart. */
  const forgetOpenOrder = () =>
    queryClient.setQueryData<InstamartStatus | null>(statusKey, (s) => (s ? { ...s, activeOrderId: null } : s));

  // The address list can also find that the Swiggy connection ended: then back to Connect, like the other calls.
  const addressError = addresses.error;
  useEffect(() => {
    const kind = addressError ? describeInstamartError(addressError).kind : null;
    if (kind === 'reconnect' || kind === 'notConnected') fail(addressError);
    // Runs once per new error. fail() only uses stable setters and the query client.
  }, [addressError]);

  // Pick the only address by itself.
  const list = addresses.data;
  useEffect(() => {
    if (!relinked || !connected || !list) return;
    // Another Swiggy account: its cart needs one of its own addresses, and new prices.
    if (addressId && !list.some((a) => a.id === addressId)) useInstamartStore.getState().reset();
    setRelinked(false);
  }, [relinked, connected, list, addressId]);
  useEffect(() => {
    const only = list?.length === 1 ? list[0] : undefined;
    if (only && addressId !== only.id) useInstamartStore.getState().setAddress(only.id);
  }, [list, addressId]);

  // -------------------------------------------------------------------------------------------
  // Screens before the flow can start
  // -------------------------------------------------------------------------------------------

  const header = (step?: number) => (
    <View style={styles.header}>
      <BackHeader title={TITLE} onBack={onBack} />
      {step ? <FlowProgress step={step} steps={canOrder ? ORDER_STEPS : undefined} /> : null}
    </View>
  );
  const goBack = <Button title="Back to grocery" variant="secondary" onPress={leave} testID="instamart-leave" />;
  const overlay = (
    <>
      {toast ? <Toast message={toast} bottom={spacing.xxxl * 4} onHide={hideToast} /> : null}
      {askWebsite ? <OpenWebsiteSheet onOpen={() => void payOnWebsite()} onClose={() => setAskWebsite(false)} /> : null}
    </>
  );

  // An old "not connected" answer is checked again before the user is asked to log in.
  const checkingLogin = !connected && !status.isFetchedAfterMount;
  const checkingAddress = connected && relinked && addresses.isPending;

  if (status.isPending || plan.isPending || (checkingLogin && !status.isError) || checkingAddress) {
    return (
      <Screen header={header()} gap={14}>
        <BlockSkeleton blocks={[120, 72, 72]} label="Loading Swiggy" testID="instamart-loading" />
      </Screen>
    );
  }

  if (status.isError || plan.isError) {
    const p = describeInstamartError(status.error ?? plan.error);
    return (
      <Screen
        header={header()}
        footer={
          <Button
            title="Try again"
            onPress={() => {
              if (status.isError) void status.refetch();
              if (plan.isError) void plan.refetch();
            }}
            loading={status.isFetching || plan.isFetching}
            testID="instamart-retry"
          />
        }
      >
        <CenterMessage icon={p.offline ? <WifiOff {...ICON} /> : <CircleAlert {...ICON} />} title={p.title} message={p.message} />
      </Screen>
    );
  }

  if (status.data === null) {
    return (
      <Screen header={header()} footer={goBack}>
        <CenterMessage icon={<ShoppingCart {...ICON} />} title="Not available yet" message="Filling your Swiggy Instamart cart is coming soon." />
      </Screen>
    );
  }

  if (connected && canOrder && orderId) {
    const payUrl = flow.order?.payUrl;
    return (
      <View style={styles.flex}>
        <PaymentWaiting
          userId={userId}
          orderId={orderId}
          header={header(4)}
          onPayAgain={
            payUrl
              ? async () => {
                  if (!(await openPayment(payUrl))) setToast('Could not open the payment page.');
                }
              : undefined
          }
          onFinished={() => {
            // Shown until the user leaves, although it is not open any more.
            if (!useInstamartStore.getState().order) flow.setOrder({ id: orderId, payUrl: null });
            forgetOpenOrder();
          }}
          onTryAgain={() => flow.setOrder(null)}
          onConnectionLost={fail}
          onOpenSwiggy={() => void pay()}
          onDone={leave}
        />
        {overlay}
      </View>
    );
  }

  if (!plan.data || plan.data.status !== 'approved') {
    return (
      <Screen header={header()} footer={goBack}>
        <CenterMessage icon={<CalendarDays {...ICON} />} title="Approve your plan first" message="Your cart is filled from the grocery list of the plan you approve." />
      </Screen>
    );
  }

  const notice = problem ? (
    <Animated.View entering={FadeIn.duration(200)}>
      <PlanNotice problem={problem}>
        {['offline', 'down', 'other', 'inProgress'].includes(problem.kind) && lastAction.current ? (
          <Button title="Try again" variant="secondary" onPress={() => lastAction.current?.()} loading={busy} testID="instamart-try-again" />
        ) : null}
        {problem.kind === 'alreadyFilled' ? <Button title="Open Swiggy" variant="secondary" onPress={() => void pay()} testID="instamart-open-filled" /> : null}
      </PlanNotice>
    </Animated.View>
  ) : null;

  // -------------------------------------------------------------------------------------------
  // Step 1: connect
  // -------------------------------------------------------------------------------------------

  if (!connected) {
    return (
      <Screen
        header={header(1)}
        footer={<Button title="Continue to Swiggy" onPress={startConnect} loading={connect.isPending} testID="instamart-connect" />}
      >
        {notice}
        <Animated.View entering={FadeInDown.duration(260)} style={styles.flex}>
          <ConnectIntro canOrder={canOrder} />
        </Animated.View>
      </Screen>
    );
  }

  // -------------------------------------------------------------------------------------------
  // Step 4: result
  // -------------------------------------------------------------------------------------------

  if (result && preview && canOrder && flow.reviewing) {
    return (
      <View style={styles.flex}>
        <ReviewPay
          userId={userId}
          previewId={preview.id}
          header={header(4)}
          onOrdered={(order) => void onOrdered(order)}
          onUncertain={() => void queryClient.invalidateQueries({ queryKey: statusKey, exact: true })}
          onConnectionLost={fail}
          onStartOver={toAddress}
          onOpenSwiggy={() => void pay()}
        />
        {overlay}
      </View>
    );
  }

  if (result) {
    return (
      <View style={styles.flex}>
        <Screen
          header={header(4)}
          gap={14}
          footer={
            <>
              {canOrder ? <Button title="Review and pay" onPress={() => flow.setReviewing(true)} testID="instamart-review" /> : null}
              <Button title="Open Swiggy to pay" variant={canOrder ? 'secondary' : 'primary'} onPress={() => void pay()} testID="instamart-pay" />
              {canOrder ? null : <Button title="Fill again" variant="secondary" onPress={toAddress} testID="instamart-fill-again" />}
              {goBack}
            </>
          }
        >
          <FillResultView result={result} />
        </Screen>
        {overlay}
      </View>
    );
  }

  // -------------------------------------------------------------------------------------------
  // Step 3: preview and confirm
  // -------------------------------------------------------------------------------------------

  if (preview) {
    if (fill.isPending && sheet === null) {
      return (
        <Screen header={header(3)}>
          <BusyCard title="Filling your Swiggy cart" message="This takes a few seconds. Nothing is ordered." testID="instamart-filling" />
        </Screen>
      );
    }
    const ticked = new Set(flow.ticked);
    const count = itemsToAdd(preview, ticked);
    const total = previewTotal(preview, ticked);
    const address = list?.find((a) => a.id === addressId);
    const footer = expired ? (
      <Button title="Check prices again" onPress={startCheck} loading={check.isPending} testID="instamart-recheck" />
    ) : (
      <Button
        title={count === 0 ? 'Nothing to add' : `Fill cart with ${count} ${count === 1 ? 'item' : 'items'}`}
        onPress={() => setSheet('confirm')}
        disabled={count === 0}
        testID="instamart-fill"
      />
    );

    return (
      <View style={styles.flex}>
        <Screen header={header(3)} gap={14} footer={check.isPending ? undefined : footer}>
          {check.isPending ? (
            <BusyCard title="Checking Instamart prices" message="Looking for each item on your list." testID="instamart-checking" />
          ) : (
            <>
              {notice}
              {expired ? (
                <PlanNotice
                  problem={{ title: 'Prices may have changed', message: 'This preview has expired. Check prices again before filling your cart.', offline: false }}
                />
              ) : null}
              <Animated.View entering={FadeInDown.duration(240)} style={styles.summary} testID="preview-summary">
                <Text style={styles.summaryLabel}>Items total on Instamart</Text>
                <Text style={styles.summaryValue} testID="preview-total">
                  {formatInr(total)}
                </Text>
                <Text style={text.small}>
                  {`${count} to add · ${preview.counts.check} to check · ${preview.counts.notAvailable} not found · ${preview.counts.couldNotCheck} not checked`}
                </Text>
                {!expired ? <Text style={text.small}>{`Price check valid until ${formatTime(preview.expiresAt)}. Swiggy can change prices. Fees are shown by Swiggy.`}</Text> : null}
                {preview.belowMinimum ? (
                  <Text style={styles.warn} testID="preview-minimum">
                    {`Below Swiggy's minimum order of ${formatInr(preview.minimumOrderInr)}. Swiggy may add a small-order fee.`}
                  </Text>
                ) : null}
              </Animated.View>
              {SECTIONS.map(({ status: s, title }) => {
                const lines = preview.lines.filter((l) => l.status === s);
                if (lines.length === 0) return null;
                return (
                  <View key={s} style={styles.list} testID={`section-${s}`}>
                    <Text style={styles.sectionTitle}>{title}</Text>
                    {s === 'check' ? <Text style={text.small}>We are not sure about these. Tick the ones you want.</Text> : null}
                    {lines.map((line, i) => (
                      <Animated.View key={line.foodId} entering={FadeInDown.delay(Math.min(i, 8) * 40).duration(220)}>
                        <PreviewRow
                          line={line}
                          ticked={ticked.has(line.foodId)}
                          disabled={expired}
                          onToggle={() => {
                            tickHaptic();
                            flow.toggle(line.foodId);
                          }}
                        />
                      </Animated.View>
                    ))}
                  </View>
                );
              })}
              {preview.lines.some((l) => l.choice?.approxWeight) ? (
                <Text style={styles.disclaimer}>"About" weights are estimates, because Swiggy sells these by the piece or bunch.</Text>
              ) : null}
              <Text style={styles.disclaimer}>
                {canOrder ? 'This only fills your cart. You see the bill before anything is ordered.' : 'Eat2Goal only fills your cart. You check it and pay in the Swiggy app.'}
              </Text>
            </>
          )}
        </Screen>

        {overlay}
        {sheet === 'confirm' ? (
          <Sheet title="Fill your Swiggy cart?" subtitle={address ? `Deliver to ${address.label}` : undefined} onClose={closeSheet} testID="confirm-sheet">
            <Text style={text.body}>
              {`${count} ${count === 1 ? 'item' : 'items'}, ${formatInr(total)} before Swiggy's fees. If your Swiggy cart already has items, we ask before replacing them. Nothing is ordered or paid.`}
            </Text>
            <Button title="Yes, fill my cart" onPress={() => sendFill(false)} loading={fill.isPending} testID="confirm-fill" />
            <Button title="Not now" variant="secondary" onPress={closeSheet} disabled={fill.isPending} testID="confirm-cancel" />
          </Sheet>
        ) : null}
        {sheet !== null && sheet !== 'confirm' ? (
          <Sheet title="Replace your Swiggy cart?" onClose={closeSheet} testID="replace-sheet">
            <Text style={text.body}>{sheet.replace}</Text>
            <Button title="Replace cart" onPress={() => sendFill(true)} loading={fill.isPending} testID="confirm-replace" />
            <Button title="Keep my cart" variant="secondary" onPress={closeSheet} disabled={fill.isPending} testID="replace-cancel" />
          </Sheet>
        ) : null}
      </View>
    );
  }

  // -------------------------------------------------------------------------------------------
  // Step 2: address
  // -------------------------------------------------------------------------------------------

  if (check.isPending) {
    return (
      <Screen header={header(2)}>
        <BusyCard title="Checking Instamart prices" message="Looking for each item on your list." testID="instamart-checking" />
      </Screen>
    );
  }

  let body;
  let footer = (
    <Button title="Check prices" onPress={startCheck} disabled={!list?.some((a) => a.id === addressId)} testID="instamart-check" />
  );
  if (addresses.isPending) {
    body = (
      <BlockSkeleton blocks={[72, 72]} label="Loading your Swiggy addresses" testID="addresses-loading" />
    );
  } else if (addresses.isError) {
    const p = describeInstamartError(addresses.error);
    body = <CenterMessage icon={p.offline ? <WifiOff {...ICON} /> : <CircleAlert {...ICON} />} title={p.title} message={p.message} />;
    footer = <Button title="Try again" onPress={() => void addresses.refetch()} loading={addresses.isFetching} testID="addresses-retry" />;
  } else if (!list || list.length === 0) {
    body = (
      <CenterMessage
        icon={<MapPin {...ICON} />}
        title="No Swiggy address yet"
        message="Add a delivery address in the Swiggy app, then come back and refresh."
      />
    );
    footer = <Button title="Refresh" onPress={() => void addresses.refetch()} loading={addresses.isFetching} testID="addresses-refresh" />;
  } else {
    body = (
      <View style={styles.list}>
        <Text style={styles.sectionTitle}>Where should Swiggy deliver?</Text>
        {list.map((a, i) => (
          <Animated.View key={a.id} entering={FadeInDown.delay(Math.min(i, 8) * 40).duration(220)}>
            <AddressCard
              address={a}
              selected={a.id === addressId}
              onPress={() => {
                tickHaptic();
                flow.setAddress(a.id);
              }}
            />
          </Animated.View>
        ))}
        <Text style={text.small}>Prices and stock depend on the address.</Text>
      </View>
    );
  }

  return (
    <Screen header={header(2)} gap={14} footer={footer}>
      {notice}
      {body}
    </Screen>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  header: { gap: spacing.sm },
  list: { gap: 10 },
  sectionTitle: { fontFamily: fontFamily.bold, fontSize: 17, color: colors.ink },
  summary: { backgroundColor: colors.primaryTint, borderRadius: radius.card, padding: spacing.md, gap: 4 },
  summaryLabel: { fontFamily: fontFamily.semibold, fontSize: fontSize.small, color: colors.proteinText },
  summaryValue: { fontFamily: fontFamily.extrabold, fontSize: 28, color: colors.ink },
  warn: { fontFamily: fontFamily.medium, fontSize: fontSize.small, lineHeight: 18, color: colors.accentText },
  disclaimer: { fontFamily: fontFamily.regular, fontSize: fontSize.caption, color: colors.inkSoft, textAlign: 'center' },
});
