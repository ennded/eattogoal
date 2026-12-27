import { useState } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import Svg, { Circle, Line, Polyline } from 'react-native-svg';
import type { WeightEntry } from '@eat2goal/shared';
import { dateLabel } from '../../lib/planDates';
import { formatKg } from '../../lib/weight';
import { colors, fontFamily, fontSize, text } from '../../theme/tokens';

const HEIGHT = 120;
const PAD = 10;
/** The scale is at least this many kg high, so half a kilo never looks like a cliff. */
const MIN_RANGE_KG = 4;

export interface ChartPoint {
  x: number;
  y: number;
}

/** Where each weight goes. Days without an entry keep their width, so the slope is honest. */
export function chartPoints(entries: WeightEntry[], width: number): ChartPoint[] {
  const times = entries.map((e) => new Date(e.date).getTime());
  const kgs = entries.map((e) => e.weightKg);
  const first = Math.min(...times);
  const span = Math.max(...times) - first || 1;
  const middle = (Math.min(...kgs) + Math.max(...kgs)) / 2;
  const range = Math.max(Math.max(...kgs) - Math.min(...kgs), MIN_RANGE_KG);
  return entries.map((e, i) => ({
    x: PAD + ((times[i]! - first) / span) * (width - 2 * PAD),
    y: HEIGHT / 2 - ((e.weightKg - middle) / range) * (HEIGHT - 2 * PAD),
  }));
}

export const entryDay = (entry: WeightEntry) => dateLabel(entry.date);

/** One line of weights, oldest first. The list under it has every number. Needs 2 entries or more. */
export function WeightChart({ entries }: { entries: WeightEntry[] }) {
  const [width, setWidth] = useState(0);
  const first = entries[0]!;
  const last = entries[entries.length - 1]!;
  const points = width > 0 ? chartPoints(entries, width) : [];
  const end = points[points.length - 1];

  return (
    <View
      accessible
      accessibilityRole="image"
      accessibilityLabel={`Your weight: ${formatKg(first.weightKg)} kg on ${entryDay(first)}, ${formatKg(last.weightKg)} kg on ${entryDay(last)}`}
      testID="weight-chart"
    >
      <View style={{ height: HEIGHT }} onLayout={(e) => setWidth(e.nativeEvent.layout.width)}>
        {end ? (
          <Svg width={width} height={HEIGHT}>
            <Line x1={0} y1={HEIGHT - 1} x2={width} y2={HEIGHT - 1} stroke={colors.track} strokeWidth={1} />
            <Polyline points={points.map((p) => `${p.x},${p.y}`).join(' ')} fill="none" stroke={colors.primary} strokeWidth={2} strokeLinejoin="round" strokeLinecap="round" />
            <Circle cx={end.x} cy={end.y} r={5} fill={colors.primary} stroke={colors.card} strokeWidth={2} />
          </Svg>
        ) : null}
      </View>
      <View style={styles.labels}>
        <View>
          <Text style={styles.kg}>{`${formatKg(first.weightKg)} kg`}</Text>
          <Text style={text.small}>{entryDay(first)}</Text>
        </View>
        <View style={styles.right}>
          <Text style={styles.kg}>{`${formatKg(last.weightKg)} kg`}</Text>
          <Text style={text.small}>{entryDay(last)}</Text>
        </View>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  labels: { flexDirection: 'row', justifyContent: 'space-between', marginTop: 6 },
  right: { alignItems: 'flex-end' },
  kg: { fontFamily: fontFamily.bold, fontSize: fontSize.label, color: colors.ink },
});
