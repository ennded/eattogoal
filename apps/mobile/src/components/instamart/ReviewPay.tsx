import { useRef, useState, type ReactElement } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { useMutation, useQuery } from '@tanstack/react-query';
import { Banknote, CircleAlert, MapPin, Smartphone, TriangleAlert, WifiOff } from 'lucide-react-native';
import { ApiError, NetworkError } from '../../lib/api';
import { describeInstamartError, fetchBill, formatInr, placeOrder, type NewSwiggyOrder } from '../../lib/instamartService';
import { shouldRetry } from '../../lib/planService';
import { colors, fontFamily, fontSize, radius, sizes, spacing, text } from '../../theme/tokens';
import { BlockSkeleton } from '../BlockSkeleton';
import { Button } from '../Button';
import { CenterMessage } from '../CenterMessage';
import { PlanNotice } from '../plan/PlanNotice';
import { PressableScale } from '../PressableScale';
import { Screen } from '../Screen';
import { BusyCard } from './BusyCard';

const ICON = { size: 40, color: colors.primary, strokeWidth: 2 } as const;

interface ReviewPayProps {
  userId: string | undefined;
  previewId: string;
  header: ReactElement;
  onOrdered: (order: NewSwiggyOrder) => void;
  /** The order may exist although we got no answer: look for it. */
  onUncertain: () => void;
  onConnectionLost: (err: unknown) => void;
  onStartOver: () => void;
  onOpenSwiggy: () => void;
}

/** The last look before a real order: items, address, Swiggy's bill, and how to pay. Every number is the API's. */
export function ReviewPay({ userId, previewId, header, onOrdered, onUncertain, onConnectionLost, onStartOver, onOpenSwiggy }: ReviewPayProps) {
  const bill = useQuery({
    queryKey: ['instamart', userId, 'bill', previewId],
    queryFn: () => fetchBill(previewId),
    retry: shouldRetry,
    // Always Swiggy's bill of now, never an old one.
    gcTime: 0,
  });
  const [paymentId, setPaymentId] = useState<string | null>(null);
  const [notice, setNotice] = useState<{ title: string; message: string; offline: boolean } | null>(null);
  // Set before mutate, so a second tap in the same frame sends nothing. The API also takes one order at a time.
  const lock = useRef(false);

  const order = useMutation({
    mutationFn: ({ billId, payment }: { billId: string; payment: string }) => placeOrder(previewId, billId, payment),
    onMutate: () => setNotice(null),
    onSuccess: onOrdered,
    onError: (err) => {
      const p = describeInstamartError(err);
      if (p.kind === 'reconnect' || p.kind === 'notConnected') {
        onConnectionLost(err);
        return;
      }
      // Whatever went wrong: the user looks at a fresh bill and chooses again.
      setPaymentId(null);
      const noAnswer = err instanceof NetworkError || !(err instanceof ApiError) || err.code === 'BAD_RESPONSE' || err.status >= 500;
      setNotice(
        noAnswer
          ? { title: 'We did not get an answer', message: 'We are checking if your order went through. Look at the bill below before you try again.', offline: p.offline }
          : { title: err.code === 'BILL_CHANGED' ? 'The bill changed' : 'Nothing was ordered', message: p.message, offline: false },
      );
      onUncertain();
      void bill.refetch();
    },
    onSettled: () => {
      lock.current = false;
    },
  });

  const send = (billId: string) => {
    if (lock.current || !paymentId) return;
    lock.current = true;
    order.mutate({ billId, payment: paymentId });
  };

  if (order.isPending) {
    return (
      <Screen header={header}>
        <BusyCard title="Placing your order" message="Please wait. Do not close the app." testID="order-sending" />
      </Screen>
    );
  }
  if (bill.isPending) {
    return (
      <Screen header={header} gap={14}>
        <BlockSkeleton blocks={[90, 180, 120]} label="Loading Swiggy's bill" testID="bill-loading" />
      </Screen>
    );
  }
  if (bill.isError) {
    const p = describeInstamartError(bill.error);
    const code = bill.error instanceof ApiError ? bill.error.code : '';
    const footer =
      code === 'ALREADY_ORDERED' ? (
        <Button title="Open Swiggy" onPress={onOpenSwiggy} testID="bill-open-swiggy" />
      ) : code === 'PREVIEW_EXPIRED' || code === 'PREVIEW_OUTDATED' ? (
        <Button title="Check prices again" onPress={onStartOver} testID="bill-start-over" />
      ) : p.kind === 'reconnect' || p.kind === 'notConnected' ? (
        <Button title="Connect Swiggy" onPress={() => onConnectionLost(bill.error)} testID="bill-connect" />
      ) : (
        <Button title="Try again" onPress={() => void bill.refetch()} loading={bill.isFetching} testID="bill-retry" />
      );
    return (
      <Screen header={header} footer={footer}>
        <CenterMessage
          icon={p.offline ? <WifiOff {...ICON} /> : <CircleAlert {...ICON} />}
          title={code === 'ALREADY_ORDERED' ? 'Already ordered' : p.title}
          message={p.message}
        />
      </Screen>
    );
  }

  const b = bill.data;
  const total = b.toPayInr === null ? 'See Swiggy' : formatInr(b.toPayInr);
  const footer = b.blockedReason ? (
    <>
      <Button title="Open Swiggy to pay" onPress={onOpenSwiggy} testID="bill-open-swiggy" />
      <Button title="Fill again" variant="secondary" onPress={onStartOver} testID="bill-start-over" />
    </>
  ) : (
    <Button
      title={paymentId ? `Place order · ${total}` : 'Choose how to pay'}
      onPress={() => send(b.billId)}
      disabled={!paymentId}
      loading={bill.isFetching}
      testID="place-order"
    />
  );

  return (
    <Screen header={header} gap={14} footer={footer}>
      {notice ? <PlanNotice problem={notice} /> : null}
      {b.blockedReason ? <PlanNotice problem={{ title: 'This cart cannot be ordered here', message: b.blockedReason, offline: false }} /> : null}
      {b.address ? (
        <View style={[styles.card, styles.row]} testID="bill-address">
          <MapPin size={22} color={colors.primary} strokeWidth={2} />
          <View style={styles.flex}>
            <Text style={styles.title}>{`Deliver to ${b.address.label}`}</Text>
            <Text style={text.small}>{b.address.addressLine}</Text>
          </View>
        </View>
      ) : null}
      {b.warnings.map((w) => (
        <View key={w} style={[styles.row, styles.warning]} accessibilityRole="alert" testID="bill-warning">
          <TriangleAlert size={20} color={colors.accentText} strokeWidth={2} />
          <Text style={[text.small, styles.flex, { color: colors.ink }]}>{w}</Text>
        </View>
      ))}
      <View style={styles.card} testID="bill-items">
        <Text style={styles.title}>{`Your items (${b.items.length})`}</Text>
        {b.items.map((item, i) => (
          <Line key={`${item.name}-${i}`} left={`${item.name} × ${item.count}`} right={formatInr(item.totalInr)} />
        ))}
        <View style={styles.divider} />
        <Line left="Items total" right={formatInr(b.itemsTotalInr)} />
        {b.fees.map((fee, i) => (
          <Line key={`${fee.label}-${i}`} left={fee.label} right={formatInr(fee.amountInr)} />
        ))}
        <View style={styles.divider} />
        <Line left="Amount to pay" right={total} strong />
      </View>
      {b.blockedReason ? null : (
        <>
          <Text style={styles.title}>How do you want to pay?</Text>
          {b.payments.map((p) => {
            const selected = p.id === paymentId;
            const Icon = p.kind === 'cash' ? Banknote : Smartphone;
            return (
              <PressableScale
                key={p.id}
                onPress={() => setPaymentId(p.id)}
                accessibilityRole="radio"
                accessibilityState={{ checked: selected }}
                accessibilityLabel={p.label}
                style={[styles.card, styles.row, styles.payment, selected && styles.selected]}
                testID={`pay-${p.id}`}
              >
                <Icon size={22} color={colors.primary} strokeWidth={2} />
                <Text style={[styles.title, styles.flex]}>{p.label}</Text>
                <View style={[styles.radio, selected && styles.radioOn]}>{selected ? <View style={styles.dot} /> : null}</View>
              </PressableScale>
            );
          })}
          <Text style={styles.small}>{`This places a real order with Swiggy. ${b.cancelHelp}`}</Text>
        </>
      )}
    </Screen>
  );
}

function Line({ left, right, strong }: { left: string; right: string; strong?: boolean }) {
  return (
    <View style={styles.line}>
      <Text style={[styles.left, strong && styles.strong]}>{left}</Text>
      <Text style={[styles.right, strong && styles.strong]}>{right}</Text>
    </View>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  card: { backgroundColor: colors.card, borderRadius: radius.card, borderWidth: 1, borderColor: colors.line, padding: spacing.md, gap: 10 },
  row: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm },
  title: { fontFamily: fontFamily.bold, fontSize: fontSize.body, color: colors.ink },
  warning: { backgroundColor: colors.warningTint, borderRadius: radius.card, padding: 14 },
  line: { flexDirection: 'row', justifyContent: 'space-between', gap: spacing.sm },
  left: { flex: 1, fontFamily: fontFamily.regular, fontSize: fontSize.label, color: colors.inkSoft },
  right: { fontFamily: fontFamily.semibold, fontSize: fontSize.label, color: colors.ink },
  strong: { fontFamily: fontFamily.extrabold, fontSize: 17, color: colors.ink },
  divider: { height: 1, backgroundColor: colors.track },
  payment: { minHeight: sizes.touchLarge },
  selected: { borderColor: colors.primary, backgroundColor: colors.primaryTint },
  radio: { width: 22, height: 22, borderRadius: 11, borderWidth: 2, borderColor: colors.line, alignItems: 'center', justifyContent: 'center' },
  radioOn: { borderColor: colors.primary },
  dot: { width: 10, height: 10, borderRadius: 5, backgroundColor: colors.primary },
  small: { fontFamily: fontFamily.regular, fontSize: fontSize.caption, color: colors.inkSoft, textAlign: 'center' },
});
