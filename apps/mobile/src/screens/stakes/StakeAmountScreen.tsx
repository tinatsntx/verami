import React from "react";
import { View, Text, TouchableOpacity } from "react-native";
import { stakeStyles } from "./StakeStyles";

type Props = {
  amountCents: number;
  onSelect: (amount: number) => void;
  onNext: () => void;
  onBack: () => void;
};

const PRESET_AMOUNTS = [500, 1000, 2000];

export function StakeAmountScreen({ amountCents, onSelect, onNext, onBack }: Props) {
  return (
    <View style={stakeStyles.card}>
      <Text style={stakeStyles.title}>Choose your hold amount</Text>
      <Text style={stakeStyles.subtitle}>
        Pick a small, refundable hold you’re both comfortable with. This is not a fee — it’s released when you both show
        or cancel with notice.
      </Text>

      <View style={stakeStyles.pillRow}>
        {PRESET_AMOUNTS.map((amt) => {
          const active = amountCents === amt;
          return (
            <TouchableOpacity
              key={amt}
              onPress={() => onSelect(amt)}
              style={[stakeStyles.pill, active && stakeStyles.pillActive]}
            >
              <Text style={[stakeStyles.pillText, active && stakeStyles.pillTextActive]}>${(amt / 100).toFixed(0)}</Text>
            </TouchableOpacity>
          );
        })}
      </View>

      <View style={stakeStyles.actions}>
        <TouchableOpacity style={[stakeStyles.button, stakeStyles.buttonSecondary]} onPress={onBack}>
          <Text style={stakeStyles.buttonTextSecondary}>Back</Text>
        </TouchableOpacity>
        <TouchableOpacity style={[stakeStyles.button, stakeStyles.buttonPrimary]} onPress={onNext}>
          <Text style={stakeStyles.buttonTextPrimary}>Next</Text>
        </TouchableOpacity>
      </View>
    </View>
  );
}
