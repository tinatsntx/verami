import React from "react";
import { View, Text, TouchableOpacity } from "react-native";
import { stakeStyles } from "./StakeStyles";

type Props = {
  graceWindowHours: number;
  onSelect: (hours: number) => void;
  onNext: () => void;
  onBack: () => void;
};

const GRACE_WINDOWS = [2, 4, 6];

export function StakeRulesScreen({ graceWindowHours, onSelect, onNext, onBack }: Props) {
  return (
    <View style={stakeStyles.card}>
      <Text style={stakeStyles.title}>Pick your grace window</Text>
      <Text style={stakeStyles.subtitle}>
        If plans change within this window, both holds are released. Outside it, the no-show side stays authorized until
        it expires.
      </Text>

      <View style={stakeStyles.pillRow}>
        {GRACE_WINDOWS.map((hours) => {
          const active = graceWindowHours === hours;
          return (
            <TouchableOpacity
              key={hours}
              onPress={() => onSelect(hours)}
              style={[stakeStyles.pill, active && stakeStyles.pillActive]}
            >
              <Text style={[stakeStyles.pillText, active && stakeStyles.pillTextActive]}>
                {hours}h grace window
              </Text>
            </TouchableOpacity>
          );
        })}
      </View>

      <Text style={stakeStyles.bullet}>• “A tiny trust layer that makes sure you both show up.”</Text>
      <Text style={stakeStyles.bullet}>• “Set a small, refundable hold. Meet as planned. Get it back automatically.”</Text>
      <Text style={stakeStyles.bullet}>• “Not a fee — just a shared promise.”</Text>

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
