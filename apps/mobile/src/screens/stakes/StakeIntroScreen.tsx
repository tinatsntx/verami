import React from "react";
import { View, Text, TouchableOpacity } from "react-native";
import { stakeStyles } from "./StakeStyles";

type Props = {
  onNext: () => void;
};

export function StakeIntroScreen({ onNext }: Props) {
  return (
    <View style={stakeStyles.card}>
      <Text style={stakeStyles.title}>Date Stakes</Text>
      <Text style={stakeStyles.subtitle}>A tiny trust layer that makes sure you both show up.</Text>
      <Text style={stakeStyles.subtitle}>
        Set a small, refundable hold. Meet as planned. Get it back automatically.
      </Text>
      <Text style={stakeStyles.subtitle}>Not a fee — just a shared promise.</Text>

      <View style={stakeStyles.actions}>
        <TouchableOpacity style={[stakeStyles.button, stakeStyles.buttonPrimary]} onPress={onNext}>
          <Text style={stakeStyles.buttonTextPrimary}>Start</Text>
        </TouchableOpacity>
      </View>
    </View>
  );
}
