package dev.xuty.surco.android

import android.content.Context
import android.content.pm.ApplicationInfo
import android.content.pm.PackageManager
import android.os.Process

/**
 * What came with the phone, as Android Auto and its assistant, and Surco itself. Any other application could read what
 * somebody listens to
 */
fun isTrusted(context: Context, uid: Int): Boolean {
    val packages = context.packageManager

    return uid == Process.myUid() || uid == Process.SYSTEM_UID || packages.getPackagesForUid(uid).orEmpty().any { name ->
        try {
            packages.getApplicationInfo(name, 0).flags and ApplicationInfo.FLAG_SYSTEM != 0
        } catch (_: PackageManager.NameNotFoundException) {
            false
        }
    }
}
