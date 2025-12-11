import React from "react";
import { View, Text, TouchableOpacity } from "react-native";
import type { DateStake } from "../../api/stakes";
import { stakeStyles } from "./StakeStyles";

type Props = {
  stake?: DateStake | null;
  onCancel?: () => void;
};

export function StakeStatusScreen({ stake, onCancel }: Props) {
  const statusLabel = stake?.status ?? "pending";
  const amount = stake ? `$${(stake.amountCents / 100).toFixed(0)}` : "—";
  return (
    <View style={stakeStyles.card}>
      <Text style={stakeStyles.title}>Stake status</Text>
      <View style={stakeStyles.statusRow}>
        <Text style={stakeStyles.subtitle}>Status</Text>
        <Text style={stakeStyles.tag}>{statusLabel}</Text>
      </View>
      <Text style={stakeStyles.subtitle}>Amount: {amount}</Text>
      <Text style={stakeStyles.subtitle}>Grace window: {stake?.graceWindowHours ?? "—"}h</Text>
      {stake?.paypalOrderId ? (
        <Text style={stakeStyles.hint}>PayPal order: {stake.paypalOrderId}</Text>
      ) : null}
      {stake?.paypalAuthorizationId ? (
        <Text style={stakeStyles.hint}>Authorization: {stake.paypalAuthorizationId}</Text>
      ) : null}
      {stake?.ruleOutcome ? <Text style={stakeStyles.hint}>Rule: {stake.ruleOutcome}</Text> : null}

      {onCancel ? (
        <View style={stakeStyles.actions}>
          <TouchableOpacity style={[stakeStyles.button, stakeStyles.buttonSecondary]} onPress={onCancel}>
            <Text style={stakeStyles.buttonTextSecondary}>Cancel hold</Text>
          </TouchableOpacity>
        </View>
      ) : null}
    </View>
  );
}
