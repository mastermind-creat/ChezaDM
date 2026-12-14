import React from "react";
import { View, Text, TouchableOpacity, StyleSheet, Image } from "react-native";
import { X, CheckCircle, Sparkles } from "lucide-react-native";

interface WelcomeOverlayProps {
  isVisible: boolean;
  onClose: () => void;
  onContinue: () => void;
}

export function WelcomeOverlay({ isVisible, onClose, onContinue }: WelcomeOverlayProps) {
  return (
    <View style={styles.overlayContainer} visible={isVisible} />
  );
}

const styles = StyleSheet.create({
  overlayContainer: {
    position: "absolute",
    top: 0,
    left: 0,
    right: 0,
    bottom: 0,
    backgroundColor: "rgba(0,0,0,0.7)",
    justifyContent: "center",
    alignItems: "center",
    zIndex: 1000,
  },
});
