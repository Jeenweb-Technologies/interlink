package com.interlinkapp

import android.app.Application
import android.app.NotificationChannel
import android.app.NotificationManager
import android.os.Build
import com.facebook.react.PackageList
import com.facebook.react.ReactApplication
import com.facebook.react.ReactHost
import com.facebook.react.ReactNativeApplicationEntryPoint.loadReactNative
import com.facebook.react.defaults.DefaultReactHost.getDefaultReactHost

class MainApplication : Application(), ReactApplication {

  override val reactHost: ReactHost by lazy {
    getDefaultReactHost(
      context = applicationContext,
      packageList =
        PackageList(this).packages.apply {
          // Packages that cannot be autolinked yet can be added manually here, for example:
          // add(MyReactNativePackage())
        },
    )
  }

  override fun onCreate() {
    super.onCreate()
    createNotificationChannels()
    loadReactNative(this)
  }

  private fun createNotificationChannels() {
    if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
      val manager = getSystemService(NotificationManager::class.java) ?: return

      val chatChannel = NotificationChannel(
        "chat_messages",
        "Chat Messages",
        NotificationManager.IMPORTANCE_HIGH
      ).apply {
        description = "Notifications for direct, group, and broadcast chat messages"
        enableVibration(true)
        setShowBadge(true)
      }

      val generalChannel = NotificationChannel(
        "general_notifications",
        "General Notifications",
        NotificationManager.IMPORTANCE_HIGH
      ).apply {
        description = "Workspace notifications, reminders, and alerts"
        enableVibration(true)
        setShowBadge(true)
      }

      manager.createNotificationChannel(chatChannel)
      manager.createNotificationChannel(generalChannel)
    }
  }
}
