import React from "react";
import { View, Text, TouchableOpacity, TextInput } from "react-native";
import { stakeStyles } from "./StakeStyles";

type Props = {
  matchId: string;
  initiatorId: string;
  counterpartId: string;
  amountCents: number;
  graceWindowHours: number;
  loading?: boolean;
  error?: string | null;
  onChangeMatch: (value: string) => void;
  onChangeInitiator: (value: string) => void;
  onChangeCounterpart: (value: string) => void;
  onConfirm: () => void;
  onBack: () => void;
};

export function StakeReviewScreen({
  matchId,
  initiatorId,
  counterpartId,
  amountCents,
  graceWindowHours,
  loading,
  error,
  onChangeMatch,
  onChangeInitiator,
  onChangeCounterpart,
  onConfirm,
  onBack,
}: Props) {
  return (
    <View style={stakeStyles.card}>
      <Text style={stakeStyles.title}>Review & confirm</Text>
      <Text style={stakeStyles.subtitle}>
        You'll start a PayPal authorization for ${(amountCents / 100).toFixed(0)} per person. If you both show, it’s
        voided automatically. If you cancel within {graceWindowHours}h, both holds release.
      </Text>

      <Text style={stakeStyles.formLabel}>Match ID</Text>
      <TextInput value={matchId} onChangeText={onChangeMatch} style={stakeStyles.input} autoCapitalize="none" />

      <Text style={stakeStyles.formLabel}>Your user ID</Text>
      <TextInput
        value={initiatorId}
        onChangeText={onChangeInitiator}
        style={stakeStyles.input}
        autoCapitalize="none"
      />

      <Text style={stakeStyles.formLabel}>Counterpart user ID</Text>
      <TextInput
        value={counterpartId}
        onChangeText={onChangeCounterpart}
        style={stakeStyles.input}
        autoCapitalize="none"
      />

      {error ? <Text style={stakeStyles.error}>{error}</Text> : null}

      <View style={stakeStyles.actions}>
        <TouchableOpacity style={[stakeStyles.button, stakeStyles.buttonSecondary]} onPress={onBack}>
          <Text style={stakeStyles.buttonTextSecondary}>Back</Text>
        </TouchableOpacity>
        <TouchableOpacity
          style={[stakeStyles.button, stakeStyles.buttonPrimary]}
          onPress={onConfirm}
          disabled={loading}
        >
          <Text style={stakeStyles.buttonTextPrimary}>{loading ? "Starting..." : "Start hold"}</Text>
        </TouchableOpacity>
      </View>
    </View>
  );
}
