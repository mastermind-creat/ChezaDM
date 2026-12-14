import React from "react";
import { View, StyleSheet } from "react-native";

function MatrixBackground() {
  return (
    <View style={matrixBackgroundStyle} />
  );
}

const matrixBackgroundStyle = {
  position: "absolute",
  top: 0,
  left: 0,
  right: 0,
  bottom: 0,
  backgroundImage:
    "linear-gradient(rgba(0,0,0,0.8), rgba(0,0,0,0.8)), url('/assets/matrix-bg.png')",
  backgroundSize: "cover",
  zIndex: -1,
};

export function UseMatrixBackground() {
  return <MatrixBackground />;
}
