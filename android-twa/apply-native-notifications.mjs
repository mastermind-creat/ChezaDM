#!/usr/bin/env node
// Patches the Bubblewrap-generated Android project in android-twa/app/ so:
// 1. Android 13+ POST_NOTIFICATIONS is requested natively on first app launch
//    by ChezaDM itself (not via Chrome's delegation PendingIntent fallback).
// 2. Delegated notifications use high-priority channels (heads-up + sound).
// 3. `chezadm://notifications` lets the app natively re-prompt or open
//    Android's App Notification Settings for com.mastermind.chezadm.
//
// Run after every `bubblewrap update` (also wired into CI and README.md).
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const TWA_DIR = path.dirname(fileURLToPath(import.meta.url));
const APP_MAIN_DIR = path.join(TWA_DIR, 'app', 'src', 'main');
const JAVA_PKG_DIR = path.join(APP_MAIN_DIR, 'java', 'com', 'mastermind', 'chezadm');
const MANIFEST_PATH = path.join(APP_MAIN_DIR, 'AndroidManifest.xml');
const VALUES_DIR = path.join(APP_MAIN_DIR, 'res', 'values');

if (!fs.existsSync(MANIFEST_PATH)) {
  console.error('error: AndroidManifest.xml not found. Run `bubblewrap update --skipVersionUpgrade` first.');
  process.exit(1);
}

fs.mkdirSync(JAVA_PKG_DIR, { recursive: true });
fs.mkdirSync(VALUES_DIR, { recursive: true });

// 1. NotificationHelper.java
const notificationHelperJava = `package com.mastermind.chezadm;

import android.Manifest;
import android.app.Activity;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.content.Context;
import android.content.Intent;
import android.content.pm.PackageManager;
import android.net.Uri;
import android.os.Build;
import android.provider.Settings;

final class NotificationHelper {
    static final String PERMISSION_POST_NOTIFICATIONS = "android.permission.POST_NOTIFICATIONS";
    private static final String CHANNEL_ID = "notifications_channel_id_high_pri";
    private static final String CHANNEL_NAME = "Notifications";

    private NotificationHelper() {}

    static boolean isPermissionGranted(Context context) {
        if (Build.VERSION.SDK_INT >= 33) {
            if (context.checkSelfPermission(PERMISSION_POST_NOTIFICATIONS)
                    != PackageManager.PERMISSION_GRANTED) {
                return false;
            }
        }
        if (Build.VERSION.SDK_INT >= 24) {
            NotificationManager nm =
                    (NotificationManager) context.getSystemService(Context.NOTIFICATION_SERVICE);
            return nm == null || nm.areNotificationsEnabled();
        }
        return true;
    }

    static boolean hasPostNotificationsPermission(Context context) {
        if (Build.VERSION.SDK_INT < 33) {
            return true;
        }
        return context.checkSelfPermission(PERMISSION_POST_NOTIFICATIONS)
                == PackageManager.PERMISSION_GRANTED;
    }

    static void ensureHighPriorityChannel(Context context) {
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.O) {
            return;
        }
        NotificationManager nm =
                (NotificationManager) context.getSystemService(Context.NOTIFICATION_SERVICE);
        if (nm == null) {
            return;
        }
        NotificationChannel existing = nm.getNotificationChannel(CHANNEL_ID);
        if (existing != null) {
            return;
        }
        NotificationChannel channel = new NotificationChannel(
                CHANNEL_ID,
                CHANNEL_NAME,
                NotificationManager.IMPORTANCE_HIGH
        );
        channel.setDescription("ChezaDM direct messages, mentions, and incoming call alerts");
        channel.enableVibration(true);
        channel.enableLights(true);
        nm.createNotificationChannel(channel);
    }

    static void openAppNotificationSettings(Activity activity) {
        Intent intent;
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
            intent = new Intent(Settings.ACTION_APP_NOTIFICATION_SETTINGS)
                    .putExtra(Settings.EXTRA_APP_PACKAGE, activity.getPackageName());
        } else {
            intent = new Intent(Settings.ACTION_APPLICATION_DETAILS_SETTINGS)
                    .setData(Uri.fromParts("package", activity.getPackageName(), null));
        }
        intent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
        try {
            activity.startActivity(intent);
        } catch (Exception ignored) {
            Intent fallback = new Intent(Settings.ACTION_APPLICATION_DETAILS_SETTINGS)
                    .setData(Uri.fromParts("package", activity.getPackageName(), null))
                    .addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
            activity.startActivity(fallback);
        }
    }
}
`;
fs.writeFileSync(path.join(JAVA_PKG_DIR, 'NotificationHelper.java'), notificationHelperJava, 'utf8');

// 2. StartupActivity.java (requests POST_NOTIFICATIONS natively on first Android 13+ launch)
const startupActivityJava = `package com.mastermind.chezadm;

import android.app.Activity;
import android.content.Intent;
import android.os.Build;
import android.os.Bundle;

import com.google.androidbrowserhelper.trusted.PrefUtils;

public class StartupActivity extends Activity {
    private static final int REQ_NOTIF_ONBOARDING = 1001;
    private boolean launched = false;

    @Override
    protected void onCreate(Bundle savedInstanceState) {
        super.onCreate(savedInstanceState);

        if (Build.VERSION.SDK_INT >= 33
                && !NotificationHelper.hasPostNotificationsPermission(this)
                && !PrefUtils.hasRequestedNotificationPermission(this)) {
            requestPermissions(
                    new String[] { NotificationHelper.PERMISSION_POST_NOTIFICATIONS },
                    REQ_NOTIF_ONBOARDING
            );
            return;
        }

        if (NotificationHelper.hasPostNotificationsPermission(this)) {
            NotificationHelper.ensureHighPriorityChannel(this);
        }
        forwardToLauncher();
    }

    @Override
    public void onRequestPermissionsResult(int requestCode, String[] permissions, int[] grantResults) {
        super.onRequestPermissionsResult(requestCode, permissions, grantResults);
        if (requestCode == REQ_NOTIF_ONBOARDING) {
            PrefUtils.setHasRequestedNotificationPermission(this);
            if (NotificationHelper.hasPostNotificationsPermission(this)) {
                NotificationHelper.ensureHighPriorityChannel(this);
            }
            forwardToLauncher();
        }
    }

    private void forwardToLauncher() {
        if (launched) {
            return;
        }
        launched = true;

        Intent src = getIntent();
        Intent next = new Intent(this, LauncherActivity.class);
        if (src != null) {
            if (src.getAction() != null) {
                next.setAction(src.getAction());
            }
            if (src.getData() != null) {
                next.setData(src.getData());
            }
            if (src.getExtras() != null) {
                next.putExtras(src.getExtras());
            }
        }
        next.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK | Intent.FLAG_ACTIVITY_NO_ANIMATION);
        startActivity(next);
        overridePendingTransition(0, 0);
        finish();
        overridePendingTransition(0, 0);
    }
}
`;
fs.writeFileSync(path.join(JAVA_PKG_DIR, 'StartupActivity.java'), startupActivityJava, 'utf8');

// 3. NotificationSettingsActivity.java (handles chezadm://notifications bridge)
const notificationSettingsActivityJava = `package com.mastermind.chezadm;

import android.app.Activity;
import android.content.Intent;
import android.net.Uri;
import android.os.Build;
import android.os.Bundle;

import com.google.androidbrowserhelper.trusted.PrefUtils;

public class NotificationSettingsActivity extends Activity {
    private static final int REQ_NOTIF_BRIDGE = 1002;

    @Override
    protected void onCreate(Bundle savedInstanceState) {
        super.onCreate(savedInstanceState);

        Intent intent = getIntent();
        Uri data = intent != null ? intent.getData() : null;
        String mode = data != null ? data.getQueryParameter("mode") : null;
        boolean forceOsSettings = "settings".equalsIgnoreCase(mode);

        if (!forceOsSettings && Build.VERSION.SDK_INT >= 33
                && !NotificationHelper.hasPostNotificationsPermission(this)) {
            boolean neverAsked = !PrefUtils.hasRequestedNotificationPermission(this);
            boolean canPromptAgain = shouldShowRequestPermissionRationale(
                    NotificationHelper.PERMISSION_POST_NOTIFICATIONS
            );
            if (neverAsked || canPromptAgain) {
                requestPermissions(
                        new String[] { NotificationHelper.PERMISSION_POST_NOTIFICATIONS },
                        REQ_NOTIF_BRIDGE
                );
                return;
            }
        }

        if (!forceOsSettings && NotificationHelper.isPermissionGranted(this)) {
            NotificationHelper.ensureHighPriorityChannel(this);
            finish();
            return;
        }

        NotificationHelper.openAppNotificationSettings(this);
        finish();
    }

    @Override
    public void onRequestPermissionsResult(int requestCode, String[] permissions, int[] grantResults) {
        super.onRequestPermissionsResult(requestCode, permissions, grantResults);
        if (requestCode == REQ_NOTIF_BRIDGE) {
            PrefUtils.setHasRequestedNotificationPermission(this);
            if (NotificationHelper.hasPostNotificationsPermission(this)) {
                NotificationHelper.ensureHighPriorityChannel(this);
            } else if (!shouldShowRequestPermissionRationale(
                    NotificationHelper.PERMISSION_POST_NOTIFICATIONS)) {
                NotificationHelper.openAppNotificationSettings(this);
            }
            finish();
        }
    }
}
`;
fs.writeFileSync(
  path.join(JAVA_PKG_DIR, 'NotificationSettingsActivity.java'),
  notificationSettingsActivityJava,
  'utf8'
);

// 4. styles.xml for dark navy StartupActivity theme (no white flash)
const stylesXml = `<?xml version="1.0" encoding="utf-8"?>
<resources>
    <style name="ChezaDMStartupTheme" parent="@android:style/Theme.NoTitleBar">
        <item name="android:windowBackground">@color/backgroundColor</item>
        <item name="android:statusBarColor">@color/colorPrimary</item>
        <item name="android:navigationBarColor">@color/navigationColor</item>
    </style>
</resources>
`;
fs.writeFileSync(path.join(VALUES_DIR, 'styles.xml'), stylesXml, 'utf8');

// 5. Patch AndroidManifest.xml idempotently
let manifest = fs.readFileSync(MANIFEST_PATH, 'utf8');

// 5a. Remove MAIN/LAUNCHER intent-filter from LauncherActivity and attach to StartupActivity
const mainLauncherFilterRegex =
  /\s*<intent-filter>\s*<action android:name="android\.intent\.action\.MAIN"\s*\/>\s*<category android:name="android\.intent\.category\.LAUNCHER"\s*\/>\s*<\/intent-filter>/;

if (!manifest.includes('android:name=".StartupActivity"')) {
  manifest = manifest.replace(mainLauncherFilterRegex, '');
  const startupActivityXml = `
        <activity
            android:name=".StartupActivity"
            android:exported="true"
            android:theme="@style/ChezaDMStartupTheme">
            <intent-filter>
                <action android:name="android.intent.action.MAIN" />
                <category android:name="android.intent.category.LAUNCHER" />
            </intent-filter>
        </activity>
`;
  manifest = manifest.replace(
    /(<activity\s+android:name="LauncherActivity")/,
    `${startupActivityXml}\n        $1`
  );
}

// 5b. Add NotificationSettingsActivity for chezadm://notifications
if (!manifest.includes('android:name=".NotificationSettingsActivity"')) {
  const notifBridgeXml = `
        <activity
            android:name=".NotificationSettingsActivity"
            android:exported="true"
            android:excludeFromRecents="true"
            android:theme="@android:style/Theme.Translucent.NoTitleBar">
            <intent-filter>
                <action android:name="android.intent.action.VIEW" />
                <category android:name="android.intent.category.DEFAULT" />
                <category android:name="android.intent.category.BROWSABLE" />
                <data
                    android:scheme="chezadm"
                    android:host="notifications" />
            </intent-filter>
        </activity>
`;
  manifest = manifest.replace(
    /(<activity\s+android:name="com\.google\.androidbrowserhelper\.trusted\.NotificationPermissionRequestActivity")/,
    `${notifBridgeXml}\n        $1`
  );
}

// 5c. Enable high-priority notifications on DelegationService
if (!manifest.includes('androidx.browser.trusted.USE_HIGH_PRI_NOTIFICATIONS')) {
  manifest = manifest.replace(
    /(<meta-data\s+android:name="android\.support\.customtabs\.trusted\.SMALL_ICON"\s+android:resource="@drawable\/ic_notification_icon"\s*\/>)/,
    `$1\n                <meta-data\n                    android:name="androidx.browser.trusted.USE_HIGH_PRI_NOTIFICATIONS"\n                    android:value="true" />`
  );
}

// 5d. Ensure NotificationPermissionRequestActivity uses a translucent theme
manifest = manifest.replace(
  '<activity android:name="com.google.androidbrowserhelper.trusted.NotificationPermissionRequestActivity" />',
  '<activity\n            android:name="com.google.androidbrowserhelper.trusted.NotificationPermissionRequestActivity"\n            android:theme="@android:style/Theme.Translucent.NoTitleBar" />'
);

fs.writeFileSync(MANIFEST_PATH, manifest, 'utf8');
console.log('Applied native Android notification onboarding & settings bridge to android-twa/app.');
