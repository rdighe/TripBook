// Explore: the TripBook assistant (ask about the trip; save the places it names), the assistant's suggestions for each
// day (add them to the day), and place search into Places to visit. As web/app.js vExplore. The chat stays on the phone.
import { useFocusEffect } from 'expo-router';
import { useCallback, useRef, useState } from 'react';
import { ActivityIndicator, Alert, KeyboardAvoidingView, Pressable, ScrollView, StyleSheet, View } from 'react-native';
import { Text, TextInput } from '../../../../components/Text';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { PlaceThumb } from '../../../../components/Stops';
import { Button, Card, Icon, tap } from '../../../../components/ui';
import * as core from '../../../../core/trip';
import { api } from '../../../../lib/api';
import { aiConsent } from '../../../../lib/native';
import { addPlace, openStop } from '../../../../lib/nav';
import { geocode } from '../../../../lib/places';
import { kv } from '../../../../lib/storage';
import { type, useColors } from '../../../../lib/theme';
import { useTrip, useTripId } from '../../../../lib/useTrip';

type Msg = { role: 'user' | 'model'; text: string; places?: { name: string; area?: string; why?: string }[] };
const PROMPTS = ['What still needs booking?', 'Ideas for a free afternoon', 'Vegetarian dinner near where we’re staying', 'What should we pack?'];

export default function Explore() {
  const id = useTripId(), c = useColors(), insets = useSafeAreaInsets();
  const t = useTrip(id), { T, E, me, canEdit } = t;
  const [chat, setChat] = useState<Msg[]>(() => kv.get(`tb:${id}:chat`, [])), [q, setQ] = useState(''), [asking, setAsking] = useState(false), [saved, setSaved] = useState<Set<string>>(new Set());
  const scroll = useRef<any>(null);
  useFocusEffect(useCallback(() => { t.store.pull(); }, [t.store]));
  if (!T) return <View style={{ flex: 1, backgroundColor: c.ground }} />;

  const keep = (m: Msg[]) => { const v = m.slice(-30); setChat(v); kv.set(`tb:${id}:chat`, v); return v; };
  const ask = async (text: string) => {
    text = text.trim(); if (!text || asking) return;
    if (!(await aiConsent())) return;
    tap(); setQ(''); const next = keep([...chat, { role: 'user', text }]); setAsking(true);
    setTimeout(() => scroll.current?.scrollToEnd({ animated: true }), 80);
    try {
      const r = await api<{ answer: string; places?: Msg['places'] }>(`/api/trips/${id}/assist`, { method: 'POST', json: { messages: next.map(m => ({ role: m.role, text: m.text })) } });
      keep([...next, { role: 'model', text: r.answer, places: r.places }]);
    } catch (e: any) { keep([...next, { role: 'model', text: e.message }]); }
    setAsking(false); setTimeout(() => scroll.current?.scrollToEnd({ animated: true }), 120);
  };
  const savePlace = async (p: NonNullable<Msg['places']>[number]) => {
    tap(); setSaved(s => new Set(s).add(p.name));
    const g = await geocode([p.name, p.area].filter(Boolean).join(', '));
    t.edit(E => core.savePlaceNote(E, me, g.lat != null ? { name: p.name, addr: g.addr, lat: g.lat, lng: g.lng } : { name: p.name, addr: p.area || '' }, p.why || '', true));
  };
  const ideas = T.days.flatMap((d: any, di: number) => core.dayStops(T, E, di).filter((s: any) => s.status === 'claude').map((s: any) => ({ d, di, s })));

  return (
    <KeyboardAvoidingView behavior="padding" style={{ flex: 1, backgroundColor: c.ground }} keyboardVerticalOffset={0}>
      <ScrollView ref={scroll} contentContainerStyle={{ paddingTop: insets.top + 8, paddingHorizontal: 16, paddingBottom: insets.bottom + 110 }} keyboardShouldPersistTaps="handled" keyboardDismissMode="interactive">
        <View style={st.aiHead}>
          <View style={[st.aiBadge, { backgroundColor: c.coral }]}><Icon name="sparkles" size={22} color="#fff" /></View>
          <View style={{ flex: 1 }}><Text style={[type.l, { color: c.ink }]}>TripBook assistant</Text><Text style={[type.sub, { color: c.ink2 }]}>Ideas, gaps in the plan, places near where you’re staying.</Text></View>
        </View>

        <View style={{ gap: 10 }}>
          {chat.map((m, i) => m.role === 'user'
            ? <View key={i} style={[st.msg, st.me, { backgroundColor: c.black }]}><Text style={{ color: c.onBlack, fontSize: 16, lineHeight: 22 }}>{m.text}</Text></View>
            : <View key={i} style={{ gap: 8 }}>
                <View style={[st.msg, { backgroundColor: c.paper }]}><Text selectable style={{ color: c.ink, fontSize: 16, lineHeight: 22 }}>{m.text}</Text></View>
                {(m.places || []).map((p, j) => (
                  <Card key={j} style={{ flexDirection: 'row', alignItems: 'center', gap: 12, padding: 12, maxWidth: '94%' }}>
                    <View style={{ flex: 1 }}><Text style={[type.s, { color: c.ink }]}>{p.name}</Text>{p.area || p.why ? <Text style={[type.foot, { color: c.ink2 }]}>{[p.area, p.why].filter(Boolean).join(' · ')}</Text> : null}</View>
                    {canEdit ? saved.has(p.name) ? <Icon name="checkmark.circle.fill" size={22} color={c.green} /> : <Button small kind="black" title="Save" onPress={() => savePlace(p)} /> : null}
                  </Card>))}
              </View>)}
          {asking ? <View style={[st.msg, { backgroundColor: c.paper, flexDirection: 'row', gap: 8 }]}><ActivityIndicator /><Text style={{ color: c.ink2 }}>Thinking…</Text></View> : null}
        </View>
        {!chat.length ? <View style={st.prompts}>{PROMPTS.map(p => <Pressable key={p} onPress={() => ask(p)} style={[st.prompt, { backgroundColor: c.paper, borderColor: c.line }]}><Text style={{ color: c.ink, fontWeight: '600' }}>{p}</Text></Pressable>)}</View> : null}

        <View style={[st.composer, { backgroundColor: c.paper, borderColor: c.line }]}>
          <TextInput value={q} onChangeText={setQ} placeholder="Ask anything about the trip" placeholderTextColor={c.ink3} multiline style={{ flex: 1, fontSize: 16, lineHeight: 21, color: c.ink, maxHeight: 140, paddingTop: 8, paddingBottom: 8, textAlignVertical: 'center' }}
            submitBehavior="submit" returnKeyType="send" onSubmitEditing={() => ask(q)} accessibilityLabel="Your question" />
          <Pressable onPress={() => ask(q)} disabled={asking || !q.trim()} style={[st.send, { backgroundColor: q.trim() && !asking ? c.coral : c.pill2 }]} accessibilityLabel="Send"><Icon name="arrow.up" size={17} color="#fff" weight="bold" /></Pressable>
        </View>
        <View style={st.disc}>
          <Icon name="info.circle" size={14} color={c.ink3} />
          <Text style={[type.foot, { color: c.ink3, flex: 1 }]}>Answers come from Google’s Gemini using your itinerary and may not be fully accurate. Check times and prices.
            {chat.length ? <Text style={{ color: c.blue, fontWeight: '600' }} onPress={() => Alert.alert('Start over?', 'This clears the conversation on this phone.', [{ text: 'Cancel', style: 'cancel' }, { text: 'Start over', onPress: () => keep([]) }])}>  Start over</Text> : null}</Text>
        </View>

        {ideas.length ? <>
          <Text style={[type.l, { color: c.ink, marginTop: 30, marginBottom: 12 }]}>Suggested for your trip</Text>
          <View style={{ gap: 10 }}>
            {ideas.map(({ d, di, s }: any) => { const p = core.posOf(T, s); return (
              <Card key={d.date + s.key} onPress={() => openStop(id, di, s.key)} style={{ flexDirection: 'row', gap: 12 }}>
                <View style={{ flex: 1, gap: 4 }}>
                  <Text style={[type.caps, { color: c.coral }]}>{core.fmtShort(d.date)}{s.time ? ' · ' + s.time : ''}</Text>
                  <Text style={[type.s, { color: c.ink }]}>{s.title}</Text>
                  {s.note ? <Text style={[type.foot, { color: c.ink2 }]} numberOfLines={3}>{s.note}</Text> : null}
                  {canEdit ? <View style={{ marginTop: 6 }}><Button small kind="black" icon="plus" title={`Add to ${core.fmtShort(d.date)}`} onPress={() => t.edit(E => core.adoptSuggestion(T, E, me, di, s.key))} /></View> : null}
                </View>
                <PlaceThumb name={core.photoName(T, s)} near={p && !p.world ? p : null} />
              </Card>); })}
          </View>
        </> : null}

        {canEdit ? <>
          <Text style={[type.l, { color: c.ink, marginTop: 30, marginBottom: 12 }]}>Find places</Text>
          <Pressable onPress={() => { tap(); addPlace(id, 'places'); }} style={[st.search, { backgroundColor: c.paper, borderColor: c.line }]}>
            <Icon name="magnifyingglass" size={17} color={c.ink3} /><Text style={{ color: c.ink3, fontSize: 16 }}>Search for restaurants, beaches, museums</Text>
          </Pressable>
          <Text style={[type.foot, { color: c.ink3, margin: 6 }]}>Places you pick are saved to Places to visit.</Text>
        </> : null}
      </ScrollView>
    </KeyboardAvoidingView>
  );
}
const st = StyleSheet.create({
  aiHead: { flexDirection: 'row', alignItems: 'center', gap: 14, marginTop: 6, marginBottom: 18 },
  aiBadge: { width: 48, height: 48, borderRadius: 16, alignItems: 'center', justifyContent: 'center' },
  msg: { borderRadius: 18, paddingHorizontal: 14, paddingVertical: 10, maxWidth: '88%', alignSelf: 'flex-start' },
  me: { alignSelf: 'flex-end' },
  prompts: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  prompt: { paddingHorizontal: 14, paddingVertical: 9, borderRadius: 18, borderWidth: StyleSheet.hairlineWidth },
  composer: { flexDirection: 'row', alignItems: 'center', gap: 10, borderRadius: 22, paddingLeft: 16, paddingRight: 6, paddingVertical: 4, minHeight: 48, marginTop: 16, borderWidth: StyleSheet.hairlineWidth },
  send: { width: 36, height: 36, borderRadius: 18, alignItems: 'center', justifyContent: 'center' },
  disc: { flexDirection: 'row', gap: 6, marginTop: 10, marginHorizontal: 4 },
  search: { flexDirection: 'row', alignItems: 'center', gap: 10, height: 50, borderRadius: 14, paddingHorizontal: 14, borderWidth: StyleSheet.hairlineWidth },
});
