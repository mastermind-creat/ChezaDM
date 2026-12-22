const fs = require('fs');
const path = require('path');
const {
  withAndroidManifest,
  withDangerousMod,
  withMainApplication,
} = require('expo/config-plugins');

const ANDROID_PERMISSIONS = [
  'android.permission.POST_NOTIFICATIONS',
  'android.permission.WAKE_LOCK',
  'android.permission.VIBRATE',
  'android.permission.USE_FULL_SCREEN_INTENT',
  'android.permission.RECEIVE_BOOT_COMPLETED',
  'android.permission.REQUEST_IGNORE_BATTERY_OPTIMIZATIONS',
];

function buildModuleKotlin(packageName) {
  return `package ${packageName}

import android.Manifest
import android.app.Notification
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.content.Context
import android.content.Intent
import android.content.pm.PackageManager
import android.media.AudioAttributes
import android.media.RingtoneManager
import android.net.Uri
import android.os.Build
import android.os.PowerManager
import android.provider.Settings
import androidx.core.app.NotificationCompat
import androidx.core.app.NotificationManagerCompat
import androidx.core.content.ContextCompat
import com.facebook.react.bridge.Arguments
import com.facebook.react.bridge.Promise
import com.facebook.react.bridge.ReactApplicationContext
import com.facebook.react.bridge.ReactContextBaseJavaModule
import com.facebook.react.bridge.ReactMethod
import com.facebook.react.bridge.ReadableMap

class ChezaNotificationsModule(private val reactContext: ReactApplicationContext) :
  ReactContextBaseJavaModule(reactContext) {

  companion object {
    const val CHANNEL_MESSAGES = "chezadm_messages_v2"
    const val CHANNEL_CALLS = "chezadm_calls_v2"
    const val CHANNEL_SOCIAL = "chezadm_social_v2"
    const val GROUP_MESSAGES = "chezadm_messages_group"
    const val SUMMARY_NOTIF_ID = 990001
    const val BADGE_SUMMARY_ID = 990002
  }

  init {
    ensureChannelsInternal()
  }

  override fun getName(): String = "ChezaNotifications"

  private fun ensureChannelsInternal() {
    if (Build.VERSION.SDK_INT < Build.VERSION_CODES.O) return
    val manager = reactContext.getSystemService(Context.NOTIFICATION_SERVICE) as? NotificationManager
      ?: return

    val defaultSoundUri = RingtoneManager.getDefaultUri(RingtoneManager.TYPE_NOTIFICATION)
    val notifAudioAttrs = AudioAttributes.Builder()
      .setUsage(AudioAttributes.USAGE_NOTIFICATION)
      .setContentType(AudioAttributes.CONTENT_TYPE_SONIFICATION)
      .build()

    val ringtoneUri = RingtoneManager.getDefaultUri(RingtoneManager.TYPE_RINGTONE)
    val callAudioAttrs = AudioAttributes.Builder()
      .setUsage(AudioAttributes.USAGE_NOTIFICATION_RINGTONE)
      .setContentType(AudioAttributes.CONTENT_TYPE_SONIFICATION)
      .build()

    val msgChannel = NotificationChannel(
      CHANNEL_MESSAGES,
      "Messages & Mentions",
      NotificationManager.IMPORTANCE_HIGH
    ).apply {
      description = "Incoming DMs, group messages, and @mentions"
      enableLights(true)
      enableVibration(true)
      vibrationPattern = longArrayOf(0, 220, 120, 220)
      lockscreenVisibility = Notification.VISIBILITY_PUBLIC
      setShowBadge(true)
      setSound(defaultSoundUri, notifAudioAttrs)
    }

    val callChannel = NotificationChannel(
      CHANNEL_CALLS,
      "Incoming Calls",
      NotificationManager.IMPORTANCE_HIGH
    ).apply {
      description = "Incoming voice and video calls"
      enableLights(true)
      enableVibration(true)
      vibrationPattern = longArrayOf(0, 600, 350, 600, 350, 600)
      lockscreenVisibility = Notification.VISIBILITY_PUBLIC
      setShowBadge(true)
      setSound(ringtoneUri, callAudioAttrs)
    }

    val socialChannel = NotificationChannel(
      CHANNEL_SOCIAL,
      "Friends, Rooms & Status",
      NotificationManager.IMPORTANCE_HIGH
    ).apply {
      description = "Friend requests, room invites, and status reactions"
      enableLights(true)
      enableVibration(true)
      vibrationPattern = longArrayOf(0, 180, 100, 180)
      lockscreenVisibility = Notification.VISIBILITY_PUBLIC
      setShowBadge(true)
      setSound(defaultSoundUri, notifAudioAttrs)
    }

    manager.createNotificationChannel(msgChannel)
    manager.createNotificationChannel(callChannel)
    manager.createNotificationChannel(socialChannel)
  }

  private fun isNotificationPermissionGranted(): Boolean {
    val nmEnabled = NotificationManagerCompat.from(reactContext).areNotificationsEnabled()
    if (!nmEnabled) return false
    if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
      return ContextCompat.checkSelfPermission(
        reactContext,
        Manifest.permission.POST_NOTIFICATIONS
      ) == PackageManager.PERMISSION_GRANTED
    }
    return true
  }

  private fun resolveChannelId(channelKey: String?): String {
    return when (channelKey) {
      "calls" -> CHANNEL_CALLS
      "social" -> CHANNEL_SOCIAL
      else -> CHANNEL_MESSAGES
    }
  }

  private fun resolveSmallIcon(): Int {
    val pkg = reactContext.packageName
    val res = reactContext.resources
    val candidates = listOf(
      Pair("notification_icon", "drawable"),
      Pair("ic_launcher_foreground", "mipmap"),
      Pair("ic_launcher", "mipmap")
    )
    for ((name, type) in candidates) {
      val id = res.getIdentifier(name, type, pkg)
      if (id != 0) return id
    }
    return android.R.drawable.stat_notify_chat
  }

  private fun wakeScreenInternal(durationMs: Long) {
    try {
      val pm = reactContext.getSystemService(Context.POWER_SERVICE) as? PowerManager ?: return
      @Suppress("DEPRECATION")
      val wl = pm.newWakeLock(
        PowerManager.SCREEN_BRIGHT_WAKE_LOCK or
          PowerManager.ACQUIRE_CAUSES_WAKEUP or
          PowerManager.ON_AFTER_RELEASE,
        "ChezaDM:IncomingAlertWake"
      )
      wl.setReferenceCounted(false)
      wl.acquire(durationMs.coerceIn(2000L, 15000L))
    } catch (_: Throwable) {
      // Ignore vendor wake-lock restrictions cleanly
    }
  }

  @ReactMethod
  fun ensureChannels(promise: Promise) {
    try {
      ensureChannelsInternal()
      promise.resolve(true)
    } catch (t: Throwable) {
      promise.reject("CHANNEL_ERROR", t.message, t)
    }
  }

  @ReactMethod
  fun areNotificationsEnabled(promise: Promise) {
    try {
      val enabled = isNotificationPermissionGranted()
      val result = Arguments.createMap().apply {
        putBoolean("enabled", enabled)
        putBoolean("osEnabled", NotificationManagerCompat.from(reactContext).areNotificationsEnabled())
      }
      promise.resolve(result)
    } catch (t: Throwable) {
      promise.reject("PERM_CHECK_ERROR", t.message, t)
    }
  }

  @ReactMethod
  fun openNotificationSettings(promise: Promise) {
    try {
      val intent = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
        Intent(Settings.ACTION_APP_NOTIFICATION_SETTINGS).apply {
          putExtra(Settings.EXTRA_APP_PACKAGE, reactContext.packageName)
        }
      } else {
        Intent(Settings.ACTION_APPLICATION_DETAILS_SETTINGS).apply {
          data = Uri.parse("package:\${reactContext.packageName}")
        }
      }
      intent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
      reactContext.startActivity(intent)
      promise.resolve(true)
    } catch (_: Throwable) {
      try {
        val fallback = Intent(Settings.ACTION_APPLICATION_DETAILS_SETTINGS).apply {
          data = Uri.parse("package:\${reactContext.packageName}")
          addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
        }
        reactContext.startActivity(fallback)
        promise.resolve(true)
      } catch (t: Throwable) {
        promise.reject("SETTINGS_OPEN_ERROR", t.message, t)
      }
    }
  }

  @ReactMethod
  fun getAppVersion(promise: Promise) {
    try {
      val pm = reactContext.packageManager
      val pkgName = reactContext.packageName
      val info = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
        pm.getPackageInfo(pkgName, PackageManager.PackageInfoFlags.of(0))
      } else {
        @Suppress("DEPRECATION")
        pm.getPackageInfo(pkgName, 0)
      }
      val versionName = info.versionName ?: ""
      val versionCode = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.P) {
        info.longVersionCode.toInt()
      } else {
        @Suppress("DEPRECATION")
        info.versionCode
      }
      val map = Arguments.createMap().apply {
        putString("versionName", versionName)
        putInt("versionCode", versionCode)
        putString("packageName", pkgName)
      }
      promise.resolve(map)
    } catch (t: Throwable) {
      promise.reject("VERSION_READ_ERROR", t.message, t)
    }
  }

  @ReactMethod
  fun getApkSha256(promise: Promise) {
    Thread {
      try {
        val apkPath = reactContext.applicationInfo.sourceDir
        if (apkPath.isNullOrEmpty()) {
          promise.resolve("")
          return@Thread
        }
        val digest = java.security.MessageDigest.getInstance("SHA-256")
        java.io.FileInputStream(apkPath).use { fis ->
          val buffer = ByteArray(64 * 1024)
          while (true) {
            val read = fis.read(buffer)
            if (read <= 0) break
            digest.update(buffer, 0, read)
          }
        }
        val hex = digest.digest().joinToString("") { "%02x".format(it) }
        promise.resolve(hex)
      } catch (_: Throwable) {
        promise.resolve("")
      }
    }.start()
  }

  private fun sendVendorBadgeBroadcasts(count: Int) {
    val safeCount = count.coerceAtLeast(0).coerceAtMost(999)
    val pkg = reactContext.packageName
    val launchIntent = reactContext.packageManager.getLaunchIntentForPackage(pkg)
    val activityClass = launchIntent?.component?.className ?: "$pkg.MainActivity"

    // 1. Samsung TouchWiz / One UI + LG + generic Android badge broadcast
    try {
      val intent = Intent("android.intent.action.BADGE_COUNT_UPDATE").apply {
        putExtra("badge_count", safeCount)
        putExtra("badge_count_package_name", pkg)
        putExtra("badge_count_class_name", activityClass)
      }
      reactContext.sendBroadcast(intent)
    } catch (_: Throwable) {}

    // 2. Sony Xperia Home launcher
    try {
      val sonyIntent = Intent("com.sonyericsson.home.action.UPDATE_BADGE").apply {
        putExtra("com.sonyericsson.home.intent.extra.badge.ACTIVITY_NAME", activityClass)
        putExtra("com.sonyericsson.home.intent.extra.badge.SHOW_MESSAGE", safeCount > 0)
        putExtra("com.sonyericsson.home.intent.extra.badge.MESSAGE", if (safeCount > 0) safeCount.toString() else "")
        putExtra("com.sonyericsson.home.intent.extra.badge.PACKAGE_NAME", pkg)
      }
      reactContext.sendBroadcast(sonyIntent)
    } catch (_: Throwable) {}

    // 3. Huawei / Honor EMUI launcher
    try {
      val bundle = android.os.Bundle().apply {
        putString("package", pkg)
        putString("class", activityClass)
        putInt("badgenumber", safeCount)
      }
      reactContext.contentResolver.call(
        Uri.parse("content://com.huawei.android.launcher.settings/badge/"),
        "change_badge",
        null,
        bundle
      )
    } catch (_: Throwable) {}

    // 4. Transsion (Tecno / Infinix / Itel) & HTC Sense fallback
    try {
      val htcIntent = Intent("com.htc.launcher.action.SET_NOTIFICATION").apply {
        putExtra("com.htc.launcher.extra.COMPONENT", "$pkg/$activityClass")
        putExtra("com.htc.launcher.extra.COUNT", safeCount)
      }
      reactContext.sendBroadcast(htcIntent)
    } catch (_: Throwable) {}
  }

  @ReactMethod
  fun setBadgeCount(count: Int, promise: Promise) {
    try {
      val safeCount = count.coerceAtLeast(0).coerceAtMost(999)
      sendVendorBadgeBroadcasts(safeCount)

      val nm = NotificationManagerCompat.from(reactContext)
      if (safeCount <= 0) {
        nm.cancel(BADGE_SUMMARY_ID)
        nm.cancel(SUMMARY_NOTIF_ID)
        promise.resolve(true)
        return
      }

      if (isNotificationPermissionGranted()) {
        ensureChannelsInternal()
        val launchIntent = (reactContext.packageManager.getLaunchIntentForPackage(reactContext.packageName) ?: Intent()).apply {
          addFlags(Intent.FLAG_ACTIVITY_SINGLE_TOP or Intent.FLAG_ACTIVITY_CLEAR_TOP or Intent.FLAG_ACTIVITY_NEW_TASK)
        }
        val pendingFlags = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.M) {
          PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE
        } else {
          PendingIntent.FLAG_UPDATE_CURRENT
        }
        val contentIntent = PendingIntent.getActivity(reactContext, BADGE_SUMMARY_ID, launchIntent, pendingFlags)
        val label = if (safeCount == 1) "1 unread message" else "$safeCount unread messages"
        val summary = NotificationCompat.Builder(reactContext, CHANNEL_MESSAGES)
          .setSmallIcon(resolveSmallIcon())
          .setContentTitle("ChezaDM")
          .setContentText(label)
          .setNumber(safeCount)
          .setBadgeIconType(NotificationCompat.BADGE_ICON_SMALL)
          .setGroup(GROUP_MESSAGES)
          .setGroupSummary(true)
          .setSilent(true)
          .setOnlyAlertOnce(true)
          .setAutoCancel(true)
          .setContentIntent(contentIntent)
          .setPriority(NotificationCompat.PRIORITY_LOW)
          .setVisibility(NotificationCompat.VISIBILITY_PRIVATE)
          .build()
        nm.notify(BADGE_SUMMARY_ID, summary)
      }
      promise.resolve(true)
    } catch (_: Throwable) {
      promise.resolve(false)
    }
  }

  @ReactMethod
  fun isIgnoringBatteryOptimizations(promise: Promise) {
    try {
      if (Build.VERSION.SDK_INT < Build.VERSION_CODES.M) {
        promise.resolve(true)
        return
      }
      val pm = reactContext.getSystemService(Context.POWER_SERVICE) as? PowerManager
      val ignoring = pm?.isIgnoringBatteryOptimizations(reactContext.packageName) ?: true
      promise.resolve(ignoring)
    } catch (_: Throwable) {
      promise.resolve(false)
    }
  }

  @ReactMethod
  fun requestIgnoreBatteryOptimizations(promise: Promise) {
    try {
      if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.M) {
        val pm = reactContext.getSystemService(Context.POWER_SERVICE) as? PowerManager
        if (pm != null && !pm.isIgnoringBatteryOptimizations(reactContext.packageName)) {
          val intent = Intent(Settings.ACTION_REQUEST_IGNORE_BATTERY_OPTIMIZATIONS).apply {
            data = Uri.parse("package:\${reactContext.packageName}")
            addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
          }
          reactContext.startActivity(intent)
          promise.resolve(true)
          return
        }
      }
      promise.resolve(true)
    } catch (_: Throwable) {
      try {
        val fallback = Intent(Settings.ACTION_IGNORE_BATTERY_OPTIMIZATION_SETTINGS).apply {
          addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
        }
        reactContext.startActivity(fallback)
        promise.resolve(true)
      } catch (_: Throwable) {
        promise.resolve(false)
      }
    }
  }

  @ReactMethod
  fun wakeScreen(durationMs: Int) {
    wakeScreenInternal(durationMs.toLong())
  }

  @ReactMethod
  fun showNotification(options: ReadableMap, promise: Promise) {
    try {
      ensureChannelsInternal()

      val isCall = if (options.hasKey("isCall")) options.getBoolean("isCall") else false
      val shouldWake = if (options.hasKey("wakeScreen")) options.getBoolean("wakeScreen") else true
      val shouldSound = if (options.hasKey("sound")) options.getBoolean("sound") else true

      if (shouldWake) {
        wakeScreenInternal(if (isCall) 10000L else 6000L)
      }

      if (!isNotificationPermissionGranted()) {
        promise.resolve(false)
        return
      }

      val notifId = if (options.hasKey("id")) options.getInt("id")
        else (System.currentTimeMillis() and 0x7FFFFFFF).toInt()
      val title = if (options.hasKey("title")) options.getString("title") ?: "ChezaDM" else "ChezaDM"
      val body = if (options.hasKey("body")) options.getString("body") ?: "" else ""
      val channelKey = if (options.hasKey("channel")) options.getString("channel") else "messages"
      val roomId = if (options.hasKey("roomId")) options.getString("roomId")?.trim() else null
      val channelId = resolveChannelId(channelKey)

      val launchIntent = if (!roomId.isNullOrEmpty()) {
        Intent(Intent.ACTION_VIEW, Uri.parse("chezadm:///\${Uri.encode(roomId)}")).apply {
          setPackage(reactContext.packageName)
          addFlags(Intent.FLAG_ACTIVITY_SINGLE_TOP or Intent.FLAG_ACTIVITY_CLEAR_TOP or Intent.FLAG_ACTIVITY_NEW_TASK)
        }
      } else {
        (reactContext.packageManager.getLaunchIntentForPackage(reactContext.packageName) ?: Intent()).apply {
          addFlags(Intent.FLAG_ACTIVITY_SINGLE_TOP or Intent.FLAG_ACTIVITY_CLEAR_TOP or Intent.FLAG_ACTIVITY_NEW_TASK)
        }
      }

      val pendingFlags = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.M) {
        PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE
      } else {
        PendingIntent.FLAG_UPDATE_CURRENT
      }

      val contentIntent = PendingIntent.getActivity(
        reactContext,
        notifId,
        launchIntent,
        pendingFlags
      )

      val badgeCount = if (options.hasKey("badgeCount")) options.getInt("badgeCount") else 0

      val builder = NotificationCompat.Builder(reactContext, channelId)
        .setSmallIcon(resolveSmallIcon())
        .setContentTitle(title)
        .setContentText(body)
        .setStyle(NotificationCompat.BigTextStyle().bigText(body))
        .setPriority(NotificationCompat.PRIORITY_MAX)
        .setVisibility(NotificationCompat.VISIBILITY_PUBLIC)
        .setAutoCancel(true)
        .setContentIntent(contentIntent)
        .setCategory(if (isCall) NotificationCompat.CATEGORY_CALL else NotificationCompat.CATEGORY_MESSAGE)

      if (channelId == CHANNEL_MESSAGES) {
        builder.setGroup(GROUP_MESSAGES)
        builder.setBadgeIconType(NotificationCompat.BADGE_ICON_SMALL)
      }
      if (badgeCount > 0) {
        builder.setNumber(badgeCount)
        sendVendorBadgeBroadcasts(badgeCount)
      }

      if (!shouldSound) {
        builder.setSilent(true)
      } else {
        val soundUri = RingtoneManager.getDefaultUri(
          if (isCall) RingtoneManager.TYPE_RINGTONE else RingtoneManager.TYPE_NOTIFICATION
        )
        builder.setSound(soundUri)
        builder.setDefaults(NotificationCompat.DEFAULT_VIBRATE or NotificationCompat.DEFAULT_LIGHTS)
      }

      if (isCall) {
        builder.setFullScreenIntent(contentIntent, true)
        builder.setTimeoutAfter(38000L)
      }

      NotificationManagerCompat.from(reactContext).notify(notifId, builder.build())
      promise.resolve(true)
    } catch (t: Throwable) {
      promise.reject("NOTIFY_ERROR", t.message, t)
    }
  }

  @ReactMethod
  fun cancelNotification(id: Int) {
    try {
      NotificationManagerCompat.from(reactContext).cancel(id)
    } catch (_: Throwable) {
    }
  }

  @ReactMethod
  fun cancelAllNotifications() {
    try {
      NotificationManagerCompat.from(reactContext).cancelAll()
    } catch (_: Throwable) {
    }
  }
}
`;
}

function buildPackageKotlin(packageName) {
  return `package ${packageName}

import android.view.View
import com.facebook.react.ReactPackage
import com.facebook.react.bridge.NativeModule
import com.facebook.react.bridge.ReactApplicationContext
import com.facebook.react.uimanager.ReactShadowNode
import com.facebook.react.uimanager.ViewManager

class ChezaNotificationsPackage : ReactPackage {
  override fun createNativeModules(reactContext: ReactApplicationContext): List<NativeModule> =
    listOf(ChezaNotificationsModule(reactContext))

  override fun createViewManagers(
    reactContext: ReactApplicationContext
  ): List<ViewManager<View, ReactShadowNode<*>>> = emptyList()
}
`;
}

module.exports = function withChezaNotifications(config) {
  const packageName = config.android?.package || 'com.mastermind.chezadm';

  // 1. Add Android permissions & turnScreenOn/showWhenLocked on MainActivity
  config = withAndroidManifest(config, (cfg) => {
    const manifest = cfg.modResults;
    const app = manifest.manifest;

    if (!Array.isArray(app['uses-permission'])) {
      app['uses-permission'] = [];
    }

    for (const perm of ANDROID_PERMISSIONS) {
      const exists = app['uses-permission'].some(
        (entry) => entry?.$?.['android:name'] === perm
      );
      if (!exists) {
        app['uses-permission'].push({ $: { 'android:name': perm } });
      }
    }

    const applications = app.application || [];
    for (const application of applications) {
      const activities = application.activity || [];
      for (const act of activities) {
        const name = act?.$?.['android:name'] || '';
        if (name === '.MainActivity' || name.endsWith('.MainActivity')) {
          act.$['android:showWhenLocked'] = 'true';
          act.$['android:turnScreenOn'] = 'true';
        }
      }
    }

    return cfg;
  });

  // 2. Register ChezaNotificationsPackage in MainApplication
  config = withMainApplication(config, (cfg) => {
    let contents = cfg.modResults.contents;
    if (!contents.includes('ChezaNotificationsPackage')) {
      if (cfg.modResults.language === 'kt' || contents.includes('PackageList(this).packages.apply')) {
        contents = contents.replace(
          'PackageList(this).packages.apply {',
          'PackageList(this).packages.apply {\n              add(ChezaNotificationsPackage())'
        );
      } else {
        contents = contents.replace(
          'List<ReactPackage> packages = new PackageList(this).getPackages();',
          'List<ReactPackage> packages = new PackageList(this).getPackages();\n      packages.add(new ChezaNotificationsPackage());'
        );
      }
      cfg.modResults.contents = contents;
    }
    return cfg;
  });

  // 3. Write native Kotlin files inside android/app/src/main/java/<packagePath>/
  config = withDangerousMod(config, [
    'android',
    async (cfg) => {
      const pkgPath = packageName.replace(/\./g, path.sep);
      const targetDir = path.join(
        cfg.modRequest.platformProjectRoot,
        'app',
        'src',
        'main',
        'java',
        pkgPath
      );
      fs.mkdirSync(targetDir, { recursive: true });
      fs.writeFileSync(
        path.join(targetDir, 'ChezaNotificationsModule.kt'),
        buildModuleKotlin(packageName),
        'utf8'
      );
      fs.writeFileSync(
        path.join(targetDir, 'ChezaNotificationsPackage.kt'),
        buildPackageKotlin(packageName),
        'utf8'
      );
      return cfg;
    },
  ]);

  return config;
};
