import React from "react";
import { View, StyleSheet } from "react-native";

function StarfieldBackground() {
  const stars = Array.from({ length: 100 }).map(() => ({
    x: Math.random() * 360,
    y: Math.random() * 640,
    speed: Math.random() * 0.5 + 0.1,
    brightness: Math.random() * 0.5 + 0.5,
  }));

  const updateStars = (stars: any[], progress: number) => {
    return stars.map((star: any) => {
      star.y += star.speed * (1 - progress);
      if (star.y > 640) {
        star.y = 0;
        star.x = Math.random() * 360;
      }
      return star;
    });
  };

  return (
    <View
      style={[
        styles.container,
        {
          background:
            "linear-gradient(rgba(0,0,0,0.5), rgba(0,0,0,0.8)),\n            url('/assets/starfield.png')",
          backgroundSize: "cover",
        },
      ]}
    >
      {/* Starfield would be rendered with Canvas or WebGL in actual implementation */}
      <Text style={styles.placeholder}>Starfield Background</Text>
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    position: "absolute",
    top: 0,
    left: 0,
    right: 0,
    bottom: 0,
    zIndex: -1,
  },
  placeholder: {
    position: "absolute",
    top: "center",
    width: 200,
    height: 50,
    background: "rgba(0,0,0,0.5)",
    color: "white",
    fontSize: 18,
    textAlign: "center",
  },
});

export function UseStarfieldBackground() {
  return <StarfieldBackground />;
}
