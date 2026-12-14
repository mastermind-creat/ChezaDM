import React, { useState } from "react";
import {
  View,
  Text,
  TouchableOpacity,
  StyleSheet,
  Modal,
  ActivityIndicator,
} from "react-native";
import { LogOut, Shield, CheckCircle, Settings as SettingsIcon } from "lucide-react-native";
import { useAuth } from "../../context/AuthContext";

interface SettingsProps {
  isOpen: boolean;
  onClose: () => void;
}

export function Settings({ isOpen, onClose }: SettingsProps) {
  const { signOut, user } = useAuth();
  const [updatingPassword, setUpdatingPassword] = useState(false);

  return (
    <Modal visible={isOpen} onRequestClose={onClose} transparent animationType="fade">
      <View style={styles.modal}>
        <View style={styles.modalHeader}>
          <Text style={styles.modalTitle}>Settings</Text>
          <TouchableOpacity onPress={onClose} style={styles.closeButton}>
            <X size={24} color="#64748b" />
          </TouchableOpacity>
        </View>

        <View style={styles.settingsList}>
          <TouchableOpacity onPress={() => alert("Privacy policy clicked")} style={styles.settingItem}>
            <View style={styles.settingIcon}>
              <Shield size={20} color="#64748b" />
            </View>
            <View style={styles.settingText}>
              <Text style={styles.settingTitle}>Privacy & Security</Text>
              <Text style={styles.settingSubtitle}>Manage your data and security settings</Text>
            </View>
          </TouchableOpacity>

          <TouchableOpacity onPress={() => alert("Notifications clicked")} style={styles.settingItem}>
            <View style={styles.settingIcon}>
              <SettingsIcon size={20} color="#64748b" />
            </View>
            <View style={styles.settingText}>
              <Text style={styles.settingTitle}>Notifications</Text>
              <Text style={styles.settingSubtitle}>Control notification preferences</Text>
            </View>
          </TouchableOpacity>

          <TouchableOpacity onPress={() => alert("Account clicked")} style={styles.settingItem}>
            <View style={styles.settingIcon}>
              <SettingsIcon size={20} color="#64748b" />
            </View>
            <View style={styles.settingText}>
              <Text style={styles.settingTitle}>Account</Text>
              <Text style={styles.settingSubtitle}>Manage your account details</Text>
            </View>
          </TouchableOpacity>

          <TouchableOpacity onPress={() => setUpdatingPassword(true)} style={styles.settingItem}>
            <View style={styles.settingIcon}>
              <SettingsIcon size={20} color="#64748b" />
            </View>
            <View style={styles.settingText}>
              <Text style={styles.settingTitle}>Change Password</Text>
              <Text style={styles.settingSubtitle}>Update your password</Text>
            </View>
          </TouchableOpacity>

          <TouchableOpacity onPress={() => alert("Help clicked")} style={styles.settingItem}>
            <View style={styles.settingIcon}>
              <SettingsIcon size={20} color="#64748b" />
            </View>
            <View style={styles.settingText}>
              <Text style={styles.settingTitle}>Help</Text>
              <Text style={styles.settingSubtitle}>Get help and support</Text>
            </View>
          </TouchableOpacity>

          <TouchableOpacity onPress={() => signOut()} style={styles.settingItem danger}>
            <View style={styles.settingIcon}>
              <LogOut size={20} color="#64748b" />
            </View>
            <View style={styles.settingText}>
              <Text style={styles.settingTitle}>Sign Out</Text>
              <Text style={styles.settingSubtitle}>End your session</Text>
            </View>
          </TouchableOpacity>
        </View>
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  modal: {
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
  settingsList: {
    padding: 20,
  },
  settingItem: {
    flexDirection: "row",
    alignItems: "center",
    paddingVertical: 12,
    paddingHorizontal: 16,
    borderBottomWidth: 1,
    borderBottomColor: "#e2e8f0",
  },
  settingIcon: {
    width: 30,
    height: 30,
    borderRadius: 6,
    backgroundColor: "#f1f5f9",
    justifyContent: "center",
    alignItems: "center",
    marginRight: 12,
  },
  settingText: {
    flex: 1,
  },
  settingTitle: {
    fontSize: 14,
    fontWeight: "600",
    color: "#1e293b",
  },
  settingSubtitle: {
    fontSize: 11,
    color: "#64748b",
    marginTop: 2,
  },
});
