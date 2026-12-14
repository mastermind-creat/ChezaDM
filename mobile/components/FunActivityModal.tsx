import React, { useState } from "react";
import {
  Modal,
  View,
  Text,
  TouchableOpacity,
  ScrollView,
  StyleSheet,
  ActivityIndicator,
} from "react-native";
import { X, Check, Play, Heart, Fire, Emoji, Shield, Timer } from "lucide-react-native";
import { useTheme } from "../context/ThemeContext";

type FunActivity = {
  id: string;
  title: string;
  description: string;
  icon: React.ComponentType;
  color: string;
};

interface FunActivityModalProps {
  isOpen: boolean;
  onClose: () => void;
  onActivitySelect: (activity: FunActivity) => void;
}

export function FunActivityModal({
  isOpen,
  onClose,
  onActivitySelect,
}: FunActivityModalProps) {
  const { theme } = useTheme();

  const activities: FunActivity[] = [
    {
      id: "1",
      title: "Live Video Call",
      description: "Start a video call with friends",
      icon: <Play size={20} color={theme.hex} />,
      color: theme.hex,
    },
    {
      id: "2",
      title: "Group Chat",
      description: "Create or join a group conversation",
      icon: <MessageSquare size={20} color={theme.hex} />,
      color: theme.hex,
    },
    {
      id: "3",
      title: "Voice Note",
      description: "Send voice notes to friends",
      icon: <Mic size={20} color={theme.hex} />,
      color: theme.hex,
    },
    {
      id: "4",
      title: "Poll",
      description: "Create a poll in the group",
      icon: <Search size={20} color={theme.hex} />,
      color: theme.hex,
    },
  ];

  return (
    <Modal
      visible={isOpen}
      transparent
      animationType="fade"
      onRequestClose={onClose}
    >
      <View style={styles.modalContainer} onPress={e => e.stopPropagation()}>
        <View style={styles.modalBox}>
          <View style={styles.modalHeader}>
            <Text style={styles.modalTitle}>Fun Activities</Text>
            <TouchableOpacity onPress={onClose} style={styles.closeButton}>
              <X size={24} color={theme.muted} />
            </TouchableOpacity>
          </View>

          <View style={styles.activityList}>
            {activities.map((activity) => (
              <TouchableOpacity
                key={activity.id}
                onPress={() => onActivitySelect(activity)}
                style={styles.activityItem}
              >
                <View style={styles.activityIconWrap}>
                  <activity.icon />
                </View>
                <View style={styles.activityDetails}>
                  <Text style={styles.activityTitle}>{activity.title}</Text>
                  <Text style={styles.activityDescription}>{activity.description}</Text>
                </View>
              </TouchableOpacity>
            ))}
          </View>
        </View>
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  modalContainer: {
    flex: 1,
    justifyContent: "flex-end",
  },
  modalBox: {
    backgroundColor: "white",
    borderTopLeftRadius: 20,
    borderTopRightRadius: 20,
    maxHeight: "80%",
    marginBottom: 20,
  },
  modalHeader: {
    padding: 20,
    borderBottomWidth: 1,
    borderBottomColor: "#e2e8f0",
  },
  modalTitle: {
    fontSize: 18,
    fontWeight: "600",
    textAlign: "center",
  },
  closeButton: {
    position: "absolute",
    top: 10,
    right: 15,
  },
  activityList: {
    padding: 20,
  },
  activityItem: {
    flexDirection: "row",
    alignItems: "center",
    paddingVertical: 12,
    paddingHorizontal: 16,
    borderBottomWidth: 1,
    borderBottomColor: "#e2e8f0",
  },
  activityIconWrap: {
    width: 40,
    height: 40,
    borderRadius: 8,
    backgroundColor: "#f1f5f9",
    justifyContent: "center",
    alignItems: "center",
    marginRight: 12,
  },
  activityDetails: {
    flex: 1,
  },
  activityTitle: {
    fontSize: 14,
    fontWeight: "600",
    color: theme.text,
  },
  activityDescription: {
    fontSize: 12,
    color: theme.muted,
    marginTop: 2,
  },
});
