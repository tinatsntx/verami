import React, { useEffect, useState } from 'react';
import { View, Text, Button, ScrollView } from 'react-native';
import { API_URL } from '../services/config';

export default function Home({ navigation }: any) {
  const [sug, setSug] = useState<string>('Loading...');

  useEffect(() => {
    fetch(`${API_URL}/v1/matches/suggestions`).then(r=>r.json()).then(j=>setSug(j.suggestions || ''));
  }, []);

  return (
    <ScrollView contentContainerStyle={{ padding:24 }}>
      <Text style={{ fontSize:20, fontWeight:'700', marginBottom:8 }}>Today’s Suggestions</Text>
      <Text style={{ marginBottom:16 }}>{sug}</Text>
      <Button title="Open a match" onPress={() => navigation.navigate('Match')} />
    </ScrollView>
  );
}
