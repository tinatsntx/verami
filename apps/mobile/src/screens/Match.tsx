import React, { useState } from 'react';
import { View, Text, TextInput, Button, ScrollView } from 'react-native';
import { API_URL } from '../services/config';

export default function Match() {
  const [partner, setPartner] = useState('Loves hiking and indie films.');
  const [mine, setMine] = useState('Daytime coffee or park walk. Budget $$.');
  const [proposal, setProposal] = useState('');

  async function propose() {
    const r = await fetch(`${API_URL}/v1/concierge/negotiate`, {
      method: 'POST',
      headers: { 'Content-Type':'application/json' },
      body: JSON.stringify({ partnerSummary: partner, myPrefs: mine }),
    });
    const j = await r.json();
    setProposal(j.proposal || '');
  }

  return (
    <ScrollView contentContainerStyle={{ padding:24 }}>
      <Text style={{ fontSize:20, fontWeight:'700', marginBottom:8 }}>Bot‑to‑Bot Proposal</Text>
      <Text style={{ fontWeight:'600' }}>Their summary</Text>
      <TextInput value={partner} onChangeText={setPartner} style={{ borderWidth:1, borderColor:'#ccc', padding:12, borderRadius:8, marginBottom:12 }} />
      <Text style={{ fontWeight:'600' }}>My prefs</Text>
      <TextInput value={mine} onChangeText={setMine} style={{ borderWidth:1, borderColor:'#ccc', padding:12, borderRadius:8, marginBottom:12 }} />
      <Button title="Propose plans" onPress={propose} />
      <Text style={{ marginTop:16 }}>{proposal}</Text>
    </ScrollView>
  );
}
