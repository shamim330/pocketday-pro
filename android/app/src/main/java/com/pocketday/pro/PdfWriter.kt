package com.pocketday.pro

import android.content.Context
import android.graphics.Canvas
import android.graphics.Color
import android.graphics.Paint
import android.graphics.Path
import android.graphics.RectF
import android.graphics.Typeface
import android.graphics.pdf.PdfDocument
import android.text.Layout
import android.text.StaticLayout
import android.text.TextPaint
import android.text.TextUtils
import org.json.JSONArray
import org.json.JSONObject
import java.io.OutputStream
import kotlin.math.max
import kotlin.math.min

/** Lays out a finished report on A4. Android's own text engine shapes Bengali conjuncts; the fonts come from the app. */
class PdfWriter(private val c: Context, private val r: JSONObject) {
  private val doc = PdfDocument(); private val w = 595; private val h = 842; private val m = 40f; private val inner = w - 2 * m
  private lateinit var page: PdfDocument.Page; private lateinit var cv: Canvas; private var y = 0f; private var n = 0
  private fun face(b: Boolean): Typeface = Typeface.createFromAsset(c.assets, "fonts/NotoSansBengali-${if (b) "SemiBold" else "Regular"}.ttf")
  private val reg = face(false); private val bold = face(true)
  private val palette = intArrayOf(0xFF196EFF.toInt(), 0xFF16A34A.toInt(), 0xFFF59E0B.toInt(), 0xFFEC4899.toInt(), 0xFF8B5CF6.toInt(), 0xFF14B8A6.toInt(), 0xFFEF4444.toInt(), 0xFF64748B.toInt())
  private fun tp(size: Float, b: Boolean = false, color: Int = 0xFF14171C.toInt()) = TextPaint(Paint.ANTI_ALIAS_FLAG).apply { typeface = if (b) bold else reg; textSize = size; this.color = color }
  private fun box(s: String, p: TextPaint, width: Float, right: Boolean = false, lines: Int = 6) =
    StaticLayout.Builder.obtain(s, 0, s.length, p, max(1, width.toInt())).setAlignment(if (right) Layout.Alignment.ALIGN_OPPOSITE else Layout.Alignment.ALIGN_NORMAL).setMaxLines(lines).setEllipsize(TextUtils.TruncateAt.END).build()
  private fun draw(l: StaticLayout, x: Float, top: Float) { cv.save(); cv.translate(x, top); l.draw(cv); cv.restore() }

  private fun start() { n++; page = doc.startPage(PdfDocument.PageInfo.Builder(w, h, n).create()); cv = page.canvas; y = m }
  private fun finish() {
    val p = tp(8f, false, 0xFF565D68.toInt()); draw(box("PocketDay Pro", p, inner), m, h - 28f); draw(box("${r.getString("page")} ${digits(n)}", p, inner, true), m, h - 28f); doc.finishPage(page)
  }
  private fun digits(v: Int) = if (r.optBoolean("bengali")) v.toString().map { '\u09E6' + (it - '0') }.joinToString("") else v.toString()
  private fun need(s: Float) { if (y + s > h - 44) { finish(); start() } }
  private fun text(s: String, size: Float, b: Boolean = false, color: Int = 0xFF14171C.toInt(), gap: Float = 4f) { val l = box(s, tp(size, b, color), inner); need(l.height + gap); draw(l, m, y); y += l.height + gap }

  fun write(out: OutputStream) {
    try {
      start(); cv.drawRect(0f, 0f, w.toFloat(), 8f, Paint().apply { color = 0xFF102443.toInt() }); y = 34f
      text(r.getString("title"), 19f, true, 0xFF102443.toInt(), 6f); r.getJSONArray("lines").each { text(it, 9.5f, false, 0xFF565D68.toInt(), 1f) }; y += 10
      summary(r.getJSONArray("summary")); val ch = r.getJSONArray("charts"); for (i in 0 until ch.length()) chart(ch.getJSONObject(i))
      val t = r.getJSONArray("tables"); for (i in 0 until t.length()) table(t.getJSONObject(i)); r.getJSONArray("notes").each { y += 4; text(it, 9f, false, 0xFF565D68.toInt()) }
      finish(); doc.writeTo(out)
    } finally { doc.close() }
  }

  private fun JSONArray.each(f: (String) -> Unit) { for (i in 0 until length()) f(getString(i)) }

  private fun summary(a: JSONArray) {
    val cw = inner / 3; val bg = Paint(Paint.ANTI_ALIAS_FLAG).apply { color = 0xFFF1F5FB.toInt() }
    for (i in 0 until a.length()) {
      if (i % 3 == 0) need(50f); val k = a.getJSONArray(i); val x = m + cw * (i % 3); cv.drawRoundRect(RectF(x + 2, y, x + cw - 2, y + 44), 8f, 8f, bg)
      draw(box(k.getString(0), tp(8f, false, 0xFF565D68.toInt()), cw - 20, false, 1), x + 10, y + 6); draw(box(k.getString(1), tp(11.5f, true), cw - 20, false, 1), x + 10, y + 20)
      if (i % 3 == 2 || i == a.length() - 1) y += 50
    }
    y += 8
  }

  private fun chart(o: JSONObject) {
    val items = o.getJSONArray("items"); if (items.length() == 0) return; need(190f); text(o.getString("title"), 12f, true, gap = 6f); val top = y; val ht = 130f; val p = Paint(Paint.ANTI_ALIAS_FLAG)
    val v = DoubleArray(items.length()) { items.getJSONObject(it).getDouble("value") }; val v2 = DoubleArray(items.length()) { items.getJSONObject(it).optDouble("value2", Double.NaN) }
    when (o.getString("kind")) {
      "donut" -> {
        val sum = v.sum(); var a = -90f; val rc = RectF(m + 14, top + 12, m + 118, top + 116); p.style = Paint.Style.STROKE; p.strokeWidth = 24f
        for (i in v.indices) { p.color = color(items.getJSONObject(i), i); val s = (v[i] / sum * 360).toFloat(); cv.drawArc(rc, a, max(.5f, s - 1), false, p); a += s }
        p.style = Paint.Style.FILL
        for (i in v.indices) { val it = items.getJSONObject(i); val ly = top + i * 16; p.color = color(it, i); cv.drawRect(m + 150, ly + 3, m + 159, ly + 12, p); draw(box(it.getString("label"), tp(9f), 160f, false, 1), m + 166, ly); draw(box(it.getString("text"), tp(9f, true), 110f, true, 1), m + 330, ly) }
      }
      else -> {
        val line = o.getString("kind") == "line"; val hi = max(1.0, max(v.max(), v2.filter { !it.isNaN() }.maxOrNull() ?: 0.0)); val lo = min(0.0, min(v.min(), v2.filter { !it.isNaN() }.minOrNull() ?: 0.0)); fun yy(x: Double) = (top + ht - (x - lo) / (hi - lo) * ht).toFloat()
        p.color = 0xFFD9DCE2.toInt(); p.strokeWidth = 1f; cv.drawLine(m, yy(0.0), m + inner, yy(0.0), p); cv.drawLine(m, yy(hi), m + inner, yy(hi), p); val gw = inner / v.size
        if (line) { val path = Path(); for (i in v.indices) { val x = if (v.size == 1) m + inner / 2 else m + inner * i / (v.size - 1); if (i == 0) path.moveTo(x, yy(v[i])) else path.lineTo(x, yy(v[i])) }; p.style = Paint.Style.STROKE; p.strokeWidth = 2f; p.color = palette[0]; cv.drawPath(path, p); p.style = Paint.Style.FILL }
        else for (i in v.indices) { val x = m + gw * i + gw / 2; val bw = min(12f, gw * .36f); p.color = palette[1]; cv.drawRect(x - bw, min(yy(0.0), yy(v[i])), x - 1, max(yy(0.0), yy(v[i])), p); if (!v2[i].isNaN()) { p.color = palette[6]; cv.drawRect(x + 1, min(yy(0.0), yy(v2[i])), x + bw, max(yy(0.0), yy(v2[i])), p) } }
        draw(box(items.getJSONObject(0).getString("label"), tp(8f, false, 0xFF565D68.toInt()), 150f, false, 1), m, top + ht + 4); if (v.size > 1) draw(box(items.getJSONObject(v.size - 1).getString("label"), tp(8f, false, 0xFF565D68.toInt()), 150f, true, 1), m + inner - 150, top + ht + 4)
        o.optJSONArray("legend")?.let { g -> for (i in 0 until g.length()) { p.color = if (i == 0) palette[1] else palette[6]; cv.drawRect(m + 190 + i * 100, top + ht + 8, m + 198 + i * 100, top + ht + 16, p); draw(box(g.getString(i), tp(8f), 85f, false, 1), m + 202 + i * 100, top + ht + 4) } }
      }
    }
    y = top + ht + 28
  }

  private fun color(o: JSONObject, i: Int): Int = try { Color.parseColor(o.getString("color")) } catch (e: Exception) { palette[i % palette.size] }

  private fun table(o: JSONObject) {
    val head = o.getJSONArray("head"); val k = head.length(); val right = o.getJSONArray("right"); val rows = o.getJSONArray("rows"); val p = tp(8.5f); val ph = tp(8.5f, true, Color.WHITE); val pb = tp(8.5f, true)
    val want = FloatArray(k) { i -> var x = ph.measureText(head.getString(i)); for (j in 0 until min(rows.length(), 200)) x = max(x, p.measureText(rows.getJSONArray(j).getString(i))); (x + 10).coerceIn(34f, 190f) }; val sum = want.sum(); val cw = FloatArray(k) { want[it] * inner / sum }
    need(60f); y += 6; text(o.getString("title"), 12f, true, gap = 5f)
    fun row(a: JSONArray, paint: TextPaint, bg: Int?, header: Boolean = false) {
      val ls = List(k) { box(a.getString(it), paint, cw[it] - 8, right.getBoolean(it), if (header) 2 else 3) }; val rh = ls.maxOf { it.height } + 7f
      if (y + rh > h - 44) { finish(); start(); if (!header) row(head, ph, 0xFF102443.toInt(), true) }
      if (bg != null) cv.drawRect(m, y, m + inner, y + rh, Paint().apply { color = bg }); var x = m; ls.forEachIndexed { i, l -> draw(l, x + 4, y + 3.5f); x += cw[i] }; y += rh
    }
    row(head, ph, 0xFF102443.toInt(), true); for (i in 0 until rows.length()) row(rows.getJSONArray(i), p, if (i % 2 == 1) 0xFFF6F8FB.toInt() else null); o.optJSONArray("total")?.let { row(it, pb, 0xFFE3EAF5.toInt()) }; y += 8
  }
}
