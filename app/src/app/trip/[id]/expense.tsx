// Add or change an expense: what, how much (local currency or dollars), category, who paid and who it's split
// between. As web/app.js expenseSheet. ?eid=… edits one.
import { router, useLocalSearchParams } from 'expo-router';
import { useState } from 'react';
import { Alert, KeyboardAvoidingView, Pressable, ScrollView } from 'react-native';
import { Text } from '../../../components/Text';
import { ChoiceRow, Group, SheetBar, TextRow } from '../../../components/Form';
import { Avatar, Button, Icon, tap } from '../../../components/ui';
import * as core from '../../../core/trip';
import { type, useColors } from '../../../lib/theme';
import { useTrip, useTripId } from '../../../lib/useTrip';

export default function Expense() {
  const id = useTripId(), { eid } = useLocalSearchParams<{ eid?: string }>(), c = useColors();
  const t = useTrip(id), { T, E, me, members } = t;
  const x = eid ? E.expenses.find((e: any) => e.id === eid) : null;
  const local = T ? core.localCur(T, E) : 'USD', people = members.map(m => core.personName(m));
  const [v, setV] = useState(() => ({ item: x?.item || '', amt: x ? String(x.usd || x.zar || '') : '', cur: x?.usd ? 'USD' : local, cat: x?.cat || 'Food',
    paidBy: x ? x.paidBy || '' : people.includes(me) ? me : people[0] || '', split: new Set<string>(x ? x.split || [] : people) }));
  if (!T) return null;
  const save = () => {
    const amt = parseFloat(v.amt);
    if (!v.item.trim()) return Alert.alert('What was it?');
    if (!(amt >= 0)) return Alert.alert('Add the amount');
    t.edit(E => core.saveExpense(E, me, { item: v.item.trim(), amt, cur: v.cur, cat: v.cat, paidBy: v.paidBy, split: people.filter(p => v.split.has(p)) }, x?.id));
    router.back();
  };
  const del = () => Alert.alert('Delete this expense?', x.item, [{ text: 'Cancel', style: 'cancel' }, { text: 'Delete', style: 'destructive', onPress: () => { t.edit(E => core.deleteExpense(E, me, x)); router.back(); } }]);

  return (
    <KeyboardAvoidingView behavior="padding" style={{ flex: 1, backgroundColor: c.ground }}>
      <SheetBar title={x ? 'Expense' : 'Add expense'} left="Cancel" right={x ? 'Save' : 'Add'} onRight={save} />
      <ScrollView contentContainerStyle={{ padding: 16, paddingBottom: 60 }} keyboardShouldPersistTaps="handled">
        <Group>
          <TextRow label="What was it?" value={v.item} onChangeText={item => setV({ ...v, item })} placeholder="Dinner at the market" autoFocus={!x} />
          <TextRow label="Amount" value={v.amt} onChangeText={a => setV({ ...v, amt: a.replace(/[^\d.]/g, '') })} keyboardType="decimal-pad" placeholder="0" last={local === 'USD'} />
          {local !== 'USD' ? <ChoiceRow label="Currency" value={v.cur} onChange={cur => setV({ ...v, cur })} options={[{ value: local, label: local }, { value: 'USD', label: 'USD' }]} last /> : null}
        </Group>
        <Group>
          <ChoiceRow label="Category" value={v.cat} onChange={cat => setV({ ...v, cat })} options={Object.keys(core.CATS).map(k => ({ value: k, label: k }))} />
          <ChoiceRow label="Paid by" value={v.paidBy} onChange={paidBy => setV({ ...v, paidBy })} options={[{ value: '', label: 'Not paid yet' }, ...people.map(p => ({ value: p, label: p }))]} last />
        </Group>
        <Group title="Split between">
          {people.map((p, i) => { const on = v.split.has(p); return (
            <Pressable key={p} onPress={() => { tap(); const s = new Set(v.split); if (on) s.delete(p); else s.add(p); setV({ ...v, split: s }); }} accessibilityRole="checkbox" accessibilityState={{ checked: on }}
              style={{ flexDirection: 'row', alignItems: 'center', gap: 12, paddingHorizontal: 16, paddingVertical: 10, borderBottomWidth: i < people.length - 1 ? 0.5 : 0, borderColor: c.line }}>
              <Avatar m={members[i]} size={30} />
              <Text style={[type.body, { color: c.ink, flex: 1, fontWeight: '600' }]}>{p}{p === me ? ' (you)' : ''}</Text>
              <Icon name={on ? 'checkmark.circle.fill' : 'circle'} size={23} color={on ? c.coral : c.ink3} />
            </Pressable>); })}
        </Group>
        {x ? <Button wide kind="danger" title="Delete expense" onPress={del} /> : null}
      </ScrollView>
    </KeyboardAvoidingView>
  );
}
