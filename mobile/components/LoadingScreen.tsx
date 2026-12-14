import React from "react";
import { View, Text, ActivityIndicator, StyleSheet } from "react-native";

function LoadingScreen() {
  return (
    <View style={styles.container}>
      <ActivityIndicator size{"large"} className={styles.loader} />
      <Text style={styles.text}>Loading...</Text>
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    justifyContent: "center",
    alignItems: "center",
    backgroundColor: "#f8f9fa",
  },
  loader: {
    marginBottom: 16,
  },
  text: {
    fontSize: 18,
    color: "#5a6b7d",
  },
});

export default LoadingScreen;
