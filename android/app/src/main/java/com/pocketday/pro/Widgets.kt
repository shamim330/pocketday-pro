package com.pocketday.pro

import android.app.PendingIntent
import android.appwidget.AppWidgetManager
import android.appwidget.AppWidgetProvider
import android.content.ComponentName
import android.content.Context
import android.widget.RemoteViews
import org.json.JSONObject
import java.time.LocalDate

/** Widgets show the last values the app wrote. Amounts stay hidden unless the user turned them on and privacy mode is off. */
object Widgets {
  fun save(c: Context, json: String) { Vault.put(c, "widgets", json); refresh(c) }

  fun refresh(c: Context) { val m = AppWidgetManager.getInstance(c); for (k in listOf(SummaryWidget::class.java, QuickWidget::class.java)) { val ids = m.getAppWidgetIds(ComponentName(c, k)); if (ids.isNotEmpty()) draw(c, m, ids, k == SummaryWidget::class.java) } }

  private fun tap(c: Context, route: String, n: Int) = PendingIntent.getActivity(c, 7000 + n, MainActivity.open(c, route), PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE)

  fun draw(c: Context, m: AppWidgetManager, ids: IntArray, full: Boolean) {
    val o = try { JSONObject(Vault.get(c, "widgets") ?: "{}") } catch (e: Exception) { JSONObject() }
    val v = RemoteViews(c.packageName, if (full) R.layout.widget_summary else R.layout.widget_quick); val hide = "••••"
    v.setTextViewText(R.id.add_expense, "+ " + o.optString("lExpense", c.getString(R.string.add_expense))); v.setTextViewText(R.id.add_income, "+ " + o.optString("lIncome", c.getString(R.string.add_income)))
    v.setOnClickPendingIntent(R.id.add_expense, tap(c, "Entry:expense", 1)); v.setOnClickPendingIntent(R.id.add_income, tap(c, "Entry:income", 2))
    if (full) {
      val fresh = o.optString("day") == LocalDate.now().toString(); val show = o.optBoolean("show")
      v.setTextViewText(R.id.l_balance, o.optString("lBalance", c.getString(R.string.total_balance))); v.setTextViewText(R.id.balance, o.optString("balance", hide))
      v.setTextViewText(R.id.l_today, o.optString("lToday")); v.setTextViewText(R.id.today, if (show && !fresh) "—" else o.optString("today", hide))
      v.setTextViewText(R.id.l_budget, o.optString("lBudget")); v.setTextViewText(R.id.budget, o.optString("budget", hide)); v.setTextViewText(R.id.l_goal, o.optString("goalName")); v.setTextViewText(R.id.goal, o.optString("goal", hide))
      v.setOnClickPendingIntent(R.id.root, tap(c, "", 0))
    }
    m.updateAppWidget(ids, v)
  }
}

class SummaryWidget : AppWidgetProvider() { override fun onUpdate(c: Context, m: AppWidgetManager, ids: IntArray) = Widgets.draw(c, m, ids, true) }
class QuickWidget : AppWidgetProvider() { override fun onUpdate(c: Context, m: AppWidgetManager, ids: IntArray) = Widgets.draw(c, m, ids, false) }
