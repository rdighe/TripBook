// Budget: the total (and per person), against a budget if one is set; who owes whom and how to settle up; spending by
// category; every expense; points used. As web/app.js vBudget.
import { useFocusEffect } from 'expo-router';
import { useCallback } from 'react';
import { Alert, Pressable, ScrollView, StyleSheet, View } from 'react-native';
import { Text } from '../../../../components/Text';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Avatar, Button, Card, Icon, Pill, tap } from '../../../../components/ui';
import * as core from '../../../../core/trip';
import { openExpense } from '../../../../lib/nav';
import { SwipeDelete } from '../../../../components/Swipe';
import { type, useColors } from '../../../../lib/theme';
import { useTrip, useTripId } from '../../../../lib/useTrip';

export default function Budget() {
  const id = useTripId(), c = useColors(), insets = useSafeAreaInsets();
  const t = useTrip(id), { T, E, me, canEdit, members } = t;
  useFocusEffect(useCallback(() => { t.store.pull(); }, [t.store]));
  if (!T) return <View style={{ flex: 1, backgroundColor: c.ground }} />;

  const people = members.map(m => ({ ...m, name: core.personName(m) }));
  const B = core.budgetCalc(T, E, people.map(p => p.name)), local = core.localCur(T, E), limit = +E.meta.budget || 0;
  const max = Math.max(...B.cats.map((x: any) => x[1]), 1), n = people.length || 1, byName = (nm: string) => people.find(p => p.name === nm) || { name: nm };

  const setBudget = () => Alert.prompt('Trip budget', 'In US dollars. Leave empty to remove it.', v => { if (v == null) return; t.edit(E => core.setBudgetLimit(E, me, parseFloat(v) || 0)); }, 'plain-text', limit ? String(limit) : '', 'decimal-pad');
  const setRate = () => canEdit && Alert.prompt(`${local} per US dollar`, undefined, v => { const r = parseFloat(v || ''); if (r > 0) t.edit(E => core.setCurrency(E, me, '', r)); }, 'plain-text', String(B.rate), 'decimal-pad');
  const addLocal = () => Alert.prompt('Local currency', 'Its three-letter code, like EUR, GBP or JPY.', code => {
    const cur = (code || '').trim().toUpperCase(); if (!/^[A-Z]{3}$/.test(cur)) return;
    setTimeout(() => Alert.prompt(`${cur} per US dollar`, undefined, v => { const r = parseFloat(v || ''); if (r > 0) t.edit(E => core.setCurrency(E, me, cur, r)); }, 'plain-text', '', 'decimal-pad'), 400);
  });

  return (
    <ScrollView style={{ backgroundColor: c.ground }} contentContainerStyle={{ paddingTop: insets.top + 8, paddingHorizontal: 16, paddingBottom: insets.bottom + 110, gap: 14 }}>
      <Text style={[type.xl, { color: c.ink, marginHorizontal: 4, marginTop: 6 }]}>Budget</Text>
      <Card style={{ gap: 10, padding: 18 }}>
        <Text style={[st.big, { color: c.ink }]}>{core.fUSD(B.total)}</Text>
        <Text style={[type.sub, { color: c.ink2 }]}>{local !== 'USD' ? core.fLOC(B.total * B.rate, local) + ' · ' : ''}{core.fUSD(B.total / n)} per person</Text>
        {limit ? <>
          <Meter pct={B.total / limit} color={B.total > limit ? c.red : c.green} />
          <Text style={[type.sub, { color: B.total > limit ? c.red : c.ink, fontWeight: '700' }]}>{B.total <= limit ? `${core.fUSD(limit - B.total)} left of your ${core.fUSD(limit)} budget` : `${core.fUSD(B.total - limit)} over your ${core.fUSD(limit)} budget`}</Text>
        </> : <>
          <Meter pct={B.total ? B.paid / B.total : 0} color={c.green} />
          <Text style={[type.sub, { color: c.ink2 }]}>Paid {core.fUSD(B.paid)} · still owed {core.fUSD(B.owed)}</Text>
        </>}
        <View style={{ flexDirection: 'row', gap: 8, flexWrap: 'wrap', marginTop: 6 }}>
          {canEdit ? <Button small kind="black" icon="plus" title="Add expense" onPress={() => openExpense(id)} /> : null}
          {canEdit ? <Button small title={limit ? 'Edit budget' : 'Set budget'} onPress={setBudget} /> : null}
          {local !== 'USD' ? <Button small title={`${B.rate} ${local} = $1`} onPress={setRate} /> : canEdit ? <Button small title="Add local currency" onPress={addLocal} /> : null}
        </View>
      </Card>

      <Card style={{ gap: 4 }}>
        <Text style={[type.l, { color: c.ink }]}>Group balances</Text>
        <Text style={[type.sub, { color: c.ink2, marginBottom: 6 }]}>{B.splitCount ? `From ${B.splitCount} shared expense${B.splitCount === 1 ? '' : 's'}.` : 'Add an expense with who paid and who it’s split between to see who owes whom.'}</Text>
        {people.map(p => { const v = B.bal[p.name] || 0; return (
          <View key={p.id} style={st.line}>
            <Avatar m={p} size={30} />
            <Text style={[type.body, { color: c.ink, flex: 1, fontWeight: '600' }]} numberOfLines={1}>{p.name}{p.name === me ? ' (you)' : ''}</Text>
            {Math.abs(v) < 0.005 ? <Text style={{ color: c.ink3 }}>Settled up</Text> : <View style={st.money}><Pill text={v > 0 ? 'gets back' : 'owes'} tone={v > 0 ? 'ok' : 'due'} /><Text style={[st.amt, { color: c.ink }]}>{core.fUSD(Math.abs(v))}</Text></View>}
          </View>); })}
        {B.settle.length ? <>
          <Text style={[type.m, { color: c.ink, marginTop: 12 }]}>Settle up</Text>
          {B.settle.map(([from, to, amt]: any, i: number) => (
            <View key={i} style={st.line}>
              <Avatar m={byName(from)} size={26} /><Icon name="chevron.right" size={12} color={c.ink3} /><Avatar m={byName(to)} size={26} />
              <Text style={[type.body, { color: c.ink, flex: 1 }]} numberOfLines={1}>{from} pays {to}</Text>
              <Text style={[st.amt, { color: c.ink }]}>{core.fUSD(amt)}</Text>
            </View>))}
        </> : null}
      </Card>

      {B.cats.length ? <Card style={{ gap: 12 }}>
        <Text style={[type.l, { color: c.ink }]}>By category</Text>
        {B.cats.map(([cat, v]: any) => { const [ic, col] = (core.CATS as any)[cat]; return (
          <View key={cat} style={{ flexDirection: 'row', alignItems: 'center', gap: 12 }}>
            <View style={[st.cbdg, { backgroundColor: col + '1f' }]}><Icon name={ic} size={16} color={col} /></View>
            <View style={{ flex: 1, gap: 6 }}>
              <View style={{ flexDirection: 'row', justifyContent: 'space-between' }}><Text style={{ color: c.ink, fontWeight: '700' }}>{cat}</Text><Text style={[st.amt, { color: c.ink }]}>{core.fUSD(v)}</Text></View>
              <View style={[st.bar, { backgroundColor: c.pill }]}><View style={{ width: `${(v / max) * 100}%`, height: '100%', borderRadius: 3, backgroundColor: col }} /></View>
            </View>
          </View>); })}
      </Card> : null}

      <Card style={{ gap: 2 }}>
        <Text style={[type.l, { color: c.ink, marginBottom: 6 }]}>Expenses</Text>
        {B.items.length ? B.items.map((b: any, i: number) => {
          const cash = b.usd || b.zar ? core.usdOf(b, B.rate) : null, [ic, col] = (core.CATS as any)[b.cat] || core.CATS.Other, edit = b.user && canEdit;
          const sub = [b.cat, b.paidBy && `paid by ${b.paidBy}`, b.split?.length && b.split.length < people.length && `split with ${b.split.join(', ')}`, b.points && `${b.points.toLocaleString()} ${b.unit}`, b.note].filter(Boolean).join(' · ');
          return (
            <SwipeDelete key={b.id || i} enabled={edit} radius={12} onDelete={() => t.edit(E => core.deleteExpense(E, me, b))}>
            <Pressable disabled={!edit} onPress={() => { tap(); openExpense(id, b.id); }} style={({ pressed }) => [st.exp, { borderColor: c.line, backgroundColor: c.paper, opacity: pressed ? 0.6 : 1 }]}>
              <View style={[st.cbdg, { width: 40, height: 40, borderRadius: 20, backgroundColor: col + '1f' }]}><Icon name={ic} size={16} color={col} /></View>
              <View style={{ flex: 1, minWidth: 0 }}><Text style={[type.s, { color: c.ink }]}>{b.item}</Text><Text style={[type.foot, { color: c.ink2 }]}>{sub}</Text></View>
              <View style={{ alignItems: 'flex-end', gap: 3 }}>
                <Text style={[st.amt, { color: c.ink }]}>{cash == null ? '—' : core.fUSD(cash)}</Text>
                {b.status === 'owed' ? <Pill text="Owed" tone="due" /> : b.status === 'tbd' ? <Pill text="Not priced" /> : b.points && !cash ? <Pill text="Points" tone="ok" /> : null}
              </View>
            </Pressable></SwipeDelete>); }) : <Text style={{ color: c.ink3 }}>No expenses yet.</Text>}
      </Card>

      {Object.keys(B.pts).length ? <Card style={{ gap: 4 }}>
        <Text style={[type.l, { color: c.ink, marginBottom: 4 }]}>Points used</Text>
        {Object.entries(B.pts).map(([u, v]: any) => <View key={u} style={st.line}><Text style={[type.body, { color: c.ink, flex: 1 }]}>{u}</Text><Text style={[st.amt, { color: c.ink }]}>{v.toLocaleString()}</Text></View>)}
        {B.redeemed ? <Text style={[type.sub, { color: c.ink2, marginTop: 6 }]}>Points stays worth {core.fLOC(B.redeemed, local)} in cash aren’t counted in the total.</Text> : null}
      </Card> : null}

      {T.unbudgeted.length ? <Card style={{ gap: 10 }}>
        <Text style={[type.m, { color: c.ink }]}>Not budgeted yet</Text>
        <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 6 }}>{T.unbudgeted.map((u: string) => <Pill key={u} text={u} />)}</View>
      </Card> : null}
    </ScrollView>
  );
}

function Meter({ pct, color }: { pct: number; color: string }) {
  const c = useColors();
  return <View style={[st.meter, { backgroundColor: c.pill }]}><View style={{ width: `${Math.min(100, Math.max(0, pct * 100))}%`, height: '100%', borderRadius: 5, backgroundColor: color }} /></View>;
}
const st = StyleSheet.create({
  big: { fontSize: 40, lineHeight: 44, fontWeight: '800', letterSpacing: -1, fontVariant: ['tabular-nums'] },
  meter: { height: 10, borderRadius: 5, overflow: 'hidden', marginTop: 4 },
  line: { flexDirection: 'row', alignItems: 'center', gap: 10, paddingVertical: 8 },
  money: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  amt: { fontSize: 16, fontWeight: '700', fontVariant: ['tabular-nums'] },
  cbdg: { width: 32, height: 32, borderRadius: 10, alignItems: 'center', justifyContent: 'center' },
  bar: { height: 6, borderRadius: 3, overflow: 'hidden' },
  exp: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingVertical: 10, borderBottomWidth: StyleSheet.hairlineWidth },
});
