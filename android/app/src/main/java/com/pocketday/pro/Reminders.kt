package com.pocketday.pro

import android.Manifest
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.content.Context
import android.content.pm.PackageManager
import android.os.Build
import androidx.core.app.NotificationCompat
import androidx.core.app.NotificationManagerCompat
import androidx.core.content.ContextCompat
import androidx.work.ExistingWorkPolicy
import androidx.work.OneTimeWorkRequestBuilder
import androidx.work.WorkManager
import androidx.work.Worker
import androidx.work.WorkerParameters
import org.json.JSONArray
import org.json.JSONObject
import java.time.Duration
import java.time.LocalDateTime
import java.util.concurrent.TimeUnit

/**
 * The app writes one list of upcoming reminders. WorkManager wakes up for the earliest, shows what is due, then waits for the next.
 * WorkManager keeps its own schedule across restarts. Times are wall-clock times, so a time zone change moves them correctly.
 */
object Reminders {
  private const val CHANNEL = "reminders"; private const val WORK = "next-reminder"

  fun allowed(c: Context) = NotificationManagerCompat.from(c).areNotificationsEnabled() && (Build.VERSION.SDK_INT < 33 || ContextCompat.checkSelfPermission(c, Manifest.permission.POST_NOTIFICATIONS) == PackageManager.PERMISSION_GRANTED)

  fun show(c: Context, id: String, title: String, body: String, route: String, hidden: Boolean) {
    if (!allowed(c)) return
    c.getSystemService(NotificationManager::class.java).createNotificationChannel(NotificationChannel(CHANNEL, c.getString(R.string.channel_reminders), NotificationManager.IMPORTANCE_DEFAULT).apply { lockscreenVisibility = NotificationCompat.VISIBILITY_PRIVATE })
    val tap = PendingIntent.getActivity(c, id.hashCode(), MainActivity.open(c, route), PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE)
    fun base() = NotificationCompat.Builder(c, CHANNEL).setSmallIcon(R.drawable.ic_notify).setColor(0xFF196EFF.toInt()).setAutoCancel(true).setContentIntent(tap)
    val b = base().setContentTitle(title).setContentText(body).setStyle(NotificationCompat.BigTextStyle().bigText(body))
    if (hidden) b.setVisibility(NotificationCompat.VISIBILITY_PRIVATE).setPublicVersion(base().setContentTitle(c.getString(R.string.app_name)).setContentText(c.getString(R.string.private_notice)).build()) else b.setVisibility(NotificationCompat.VISIBILITY_PUBLIC)
    try { NotificationManagerCompat.from(c).notify(id.hashCode(), b.build()) } catch (e: SecurityException) { /* permission removed a moment ago */ }
  }

  @Synchronized fun save(c: Context, json: String, hidden: Boolean) { Vault.put(c, "reminders", JSONObject().put("hidden", hidden).put("list", JSONArray(json)).toString()); next(c, LocalDateTime.now()) }

  private fun load(c: Context): JSONObject? = try { Vault.get(c, "reminders")?.let { JSONObject(it) } } catch (e: Exception) { null }

  private fun next(c: Context, now: LocalDateTime) {
    val l = load(c)?.optJSONArray("list"); val wm = WorkManager.getInstance(c); val fired = fired(c); var first: LocalDateTime? = null
    if (l != null) for (i in 0 until l.length()) { val o = l.getJSONObject(i); val t = LocalDateTime.parse(o.getString("at")); if (o.getString("id") + o.getString("at") !in fired && t.isAfter(now.minusHours(18)) && (first == null || t.isBefore(first))) first = t }
    if (first == null) { wm.cancelUniqueWork(WORK); return }
    val ms = Duration.between(now, first).toMillis().coerceAtLeast(0)
    wm.enqueueUniqueWork(WORK, ExistingWorkPolicy.REPLACE, OneTimeWorkRequestBuilder<ReminderWorker>().setInitialDelay(ms, TimeUnit.MILLISECONDS).build())
  }

  private fun store(c: Context) = c.getSharedPreferences("fired", Context.MODE_PRIVATE)
  private fun fired(c: Context): Set<String> = store(c).getStringSet("ids", emptySet())!!

  /** Each reminder is marked before it is shown, so a repeated run after a restart cannot show it twice. */
  @Synchronized fun run(c: Context) {
    val o = load(c) ?: return; val l = o.getJSONArray("list"); val now = LocalDateTime.now(); val done = fired(c).toMutableSet(); val known = HashSet<String>(); val due = ArrayList<JSONObject>()
    for (i in 0 until l.length()) { val x = l.getJSONObject(i); val k = x.getString("id") + x.getString("at"); known.add(k); val t = LocalDateTime.parse(x.getString("at")); if (k !in done && !t.isAfter(now.plusSeconds(30)) && t.isAfter(now.minusHours(18))) { due.add(x); done.add(k) } }
    done.retainAll(known); store(c).edit().putStringSet("ids", done).commit()
    due.take(8).forEach { show(c, it.getString("id"), it.getString("title"), it.getString("body"), it.getString("route"), o.optBoolean("hidden", true)) }; next(c, now)
  }
}

class ReminderWorker(c: Context, p: WorkerParameters) : Worker(c, p) {
  override fun doWork(): Result { Reminders.run(applicationContext); Widgets.refresh(applicationContext); return Result.success() }
}
