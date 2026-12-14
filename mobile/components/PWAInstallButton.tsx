import React from "react";
import { View, Text, TouchableOpacity, StyleSheet, Alert } from "react-native";

interface PWAInstallButtonProps {
  variant?: "compact" | "standard";
  onClick?: () => void;
}

export function PWAInstallButton({ variant = "compact", onClick }: PWAInstallButtonProps) {
  const isInStandaloneMode = window.matchMedia("(display-mode: standalone)").matches;

  if (isInStandaloneMode) {
    return null;
  }

  const handleClick = () => {
    if (onClick) onClick();
    else {
      Alert.alert(
        "Add to Home Screen",
        "Would you like to add ChezaChat to your home screen?",
        [
          {
            text: "Cancel",
            style: "cancel",
          },
          {
            text: "Add",
            onPress: async () => {
              if (navigator?.standalone !== true) {
                // Show browser install prompt
                window.navigator?.springboard?.installPrompt?.show?.();
              }
            },
          },
        ]
      );
    }
  };

  const buttonStyle = variant === "compact"
    ? styles.compact
    : styles.standard;

  return (
    <TouchableOpacity onPress={handleClick} style={buttonStyle}>
      <Text style={styles.text}>{variant === "compact" ? "Install" : "Add to Home Screen"}</Text>
    </TouchableOpacity>
  );
}

const styles = StyleSheet.create({
  compact: {
    padding: 8,
    backgroundColor: "#3f6bac",
    borderRadius: 6,
    margin: 8,
  },
  standard: {
    padding: 12,
    backgroundColor: "#3f6bac",
    borderRadius: 8,
    margin: 16,
  },
  text: {
    color: "white",
    fontSize: variant === "compact" ? 12 : 14,
    fontWeight: "600",
    textAlign: "center",
  },
});
