import React, { useState } from 'react';
import { View, Text, TextInput, Button, ScrollView } from 'react-native';
import { API_URL } from '../services/config';

export default function ConciergeChat({ navigation }: any) {
  const [name, setName] = useState('');
  const [reply, setReply] = useState('');

  async function start() {
    const r = await fetch(`${API_URL}/v1/concierge/intake:start`, {
      method: 'POST',
      headers: { 'Content-Type':'application/json' },
      body: JSON.stringify({ name }),
    });
    const j = await r.json();
    setReply(j.message || 'No response');
  }

  return (
    <ScrollView contentContainerStyle={{ padding:24 }}>
      <Text style={{ fontSize:20, fontWeight:'700', marginBottom:8 }}>Concierge Intake</Text>
      <TextInput
        placeholder="Your name"
        value={name}
        onChangeText={setName}
        style={{ borderWidth:1, borderColor:'#ccc', padding:12, borderRadius:8, marginBottom:12 }}
      />
      <Button title="Begin" onPress={start} />
      <Text style={{ marginTop:16 }}>{reply}</Text>
      <Button title="Next → Home" onPress={() => navigation.replace('Home')} />
    </ScrollView>
  );
}
