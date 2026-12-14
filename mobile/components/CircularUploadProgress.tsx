import React, { useState, useRef } from "react";
import { View, Text, StyleSheet } from "react-native";

type CircularUploadProgressProps = {
  progress: number;
  size?: number;
};

export function CircularUploadProgress({ progress, size = 60 }: CircularUploadProgressProps) {
  const [animProgress, setAnimProgress] = useState(0);
  const ref = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const animate = () => {
      setAnimProgress((prev) => {
        const next = prev + 0.01;
        return next >= 1 ? 0 : next;
      });
    };
    const id = setInterval(animate, 20);
    return () => clearInterval(id);
  }, []);

  const strokeDasharray = `${2 * Math.PI * (size / 2 - 8)}`;
  const strokeOffset = `${2 * Math.PI * (size / 2 - 8) * (1 - progress / 100)}`;

  return (
    <View
      style={[
        styles.container,
        {
          width: size,
          height: size,
        },
        ref && { ref },
      ]}
    >
      <svg viewBox="0 0 {size} {size}" style={{ transform: "rotate(-90deg)" }}>
        <circle
          cx={size / 2}
          cy={size / 2}
          r={size / 2 - 8}
          fill="none"
          stroke="rgba(100,116,139,0.3)"
          strokeWidth={8}
        />
        <circle
          cx={size / 2}
          cy={size / 2}
          r={size / 2 - 8}
          fill="none"
          stroke={progress > 0 ? "#10b981" : "#64748b"}
          strokeWidth={8}
          strokeDasharray={strokeDasharray}
          strokeOffset={strokeOffset}
        />
      </svg>
      {progress >= 100 && (
        <Text style={styles.text}>{Math.round(progress)}%</Text>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    position: "relative",
  },
  text: {
    position: "absolute",
    top: "50%",
    left: "50%",
    transform: [{ translateX: -10 }, { translateY: -10 }],
    fontSize: 12,
    color: "#64748b",
  },
});
